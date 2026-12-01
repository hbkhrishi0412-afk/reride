import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import {
  testDriveBookingState,
  type Vehicle,
  type User,
  type RatingEligibility,
  type DealLead,
  type CertifiedInspection,
} from '../types';
import {
  useTranslatedText,
  useTranslatedArray,
  useTranslatedFields,
} from '../hooks/useTranslatedText';
import { useTrackVehicleView } from '../hooks/useTrackVehicleView';
import { getFirstValidImage, getValidImages, swapToPlaceholderOnError } from '../utils/imageUtils';
import { MobileImageGallery } from './MobileImageGallery';
import { MobileShareSheet } from './MobileShareSheet';
import { MobileEMICalculator } from './MobileEMICalculator';
import { scrollAppToTop } from '../utils/scrollAppToTop';
import { calculateMonthlyEmi } from '../utils/numberUtils';
import { getFollowersCount } from '../services/buyerEngagementService';
import { MobileVehicleTrustStrip } from './MobileVehicleTrustStrip';
import { ListingTrustChips } from './ListingTrustChips.js';
import { ListingTrustStatusBar } from './ListingTrustStatusBar.js';
import { isListingAvailable } from '../utils/listingStock.js';
import StarRating from './StarRating';
import { PriceInsights, PRICE_ANALYSIS_ENABLED } from './PriceInsights';
import { findSimilarVehicles } from '../utils/vehiclePricing';
import SellerDisclosureDisplay from './SellerDisclosureDisplay';
import VehicleDescriptionDisplay from './VehicleDescriptionDisplay';
import VehicleFeatureSpecsPanel from './VehicleFeatureSpecsPanel';
import VerificationBadge from './VerificationBadge';
import { ListingStockBadge } from './ListingStockBadge.js';
import { fetchRatingEligibility, submitPeerRating } from '../services/vehicleTrustService';
import { useApp } from './AppProvider';
import { isCompareDisabledForVehicle } from '../utils/compareList.js';
import { enrichVehicleWithSellerInfo, resolveVehicleSellerEmail } from '../utils/vehicleEnrichment';
import { getDealLead } from '../services/dealService';
import DealStageChip from './DealStageChip';
import { maskVehicleIdentifier } from '../utils/vehiclePrivacy';
import { hasSellerDisclosureReport } from '../utils/listingTrust.js';
import { getPublishedVehicleDetail } from '../services/dataService.js';
import {
  findVehicleByIdentity,
  getCanonicalPrimaryKey,
  vehicleIdsEqual,
} from '../utils/vehicleIdentity.js';
import { stringifyVehicleForSession } from '../utils/vehicleSessionCache.js';
import { isRerideStaffPick } from '../utils/staffPick.js';
import {
  formatInsuranceValidity,
  INSURANCE_INVALID_DATE_TOKEN,
} from '../utils/formatInsuranceValidity.js';

interface MobileVehicleDetailProps {
  vehicle: Vehicle;
  onBack: () => void;
  comparisonList: number[];
  onToggleCompare: (id: number) => void;
  onAddSellerRating?: (sellerEmail: string, rating: number) => void;
  wishlist: number[];
  onToggleWishlist: (id: number) => void;
  currentUser: User | null;
  onFlagContent?: (type: 'vehicle' | 'conversation', id: number | string, reason: string) => void;
  users: User[];
  onViewSellerProfile: (sellerEmail: string) => void;
  onStartChat: (vehicle: Vehicle) => void;
  onRequestTestDrive?: (
    vehicle: Vehicle,
    details: { date: string; time: string }
  ) => void | Promise<void>;
  /** Sign-in for gated tabs (e.g. Vahan) / chat without starting the deal. */
  onRequestLogin: () => void;
  recommendations: Vehicle[];
  onSelectVehicle: (vehicle: Vehicle) => void;
  updateVehicle?: (
    id: number,
    updates: Partial<Vehicle>,
    options?: { skipToast?: boolean }
  ) => Promise<void>;
}

const MobileCertifiedInspectionReport: React.FC<{ report: CertifiedInspection }> = ({ report }) => {
  const scoreColor = (score: number) => {
    if (score >= 90) return 'bg-green-500';
    if (score >= 75) return 'bg-blue-500';
    return 'bg-orange-500';
  };

  return (
    <div className="rounded-xl border border-orange-100 bg-orange-50/40 p-4">
      <div className="mb-3 flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-orange-100 text-orange-600">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            className="h-5 w-5"
            viewBox="0 0 20 20"
            fill="currentColor"
            aria-hidden
          >
            <path
              fillRule="evenodd"
              d="M6.267 3.455a3.066 3.066 0 001.745-.723 3.066 3.066 0 013.976 0 3.066 3.066 0 001.745.723 3.066 3.066 0 012.812 2.812c.051.643.304 1.254.723 1.745a3.066 3.066 0 010 3.976 3.066 3.066 0 00-.723 1.745 3.066 3.066 0 01-2.812 2.812 3.066 3.066 0 00-1.745.723 3.066 3.066 0 01-3.976 0 3.066 3.066 0 00-1.745-.723 3.066 3.066 0 01-2.812-2.812 3.066 3.066 0 00-.723-1.745 3.066 3.066 0 010-3.976 3.066 3.066 0 00.723-1.745 3.066 3.066 0 012.812-2.812zm7.44-1.22a.75.75 0 00-1.06 0L8.172 6.172a.75.75 0 00-1.06 1.06L8.94 9.332a.75.75 0 001.191.04l3.22-4.294a.75.75 0 00-.04-1.19z"
              clipRule="evenodd"
            />
          </svg>
        </div>
        <div className="min-w-0">
          <h3 className="text-base font-semibold text-gray-900">Seller Photo Check</h3>
          <p className="text-xs text-gray-600">
            Inspected by {report.inspector} on {new Date(report.date).toLocaleDateString()}
          </p>
        </div>
      </div>
      <p className="mb-4 text-sm italic text-gray-700">{report.summary}</p>
      <div className="space-y-3">
        {Object.entries(report.scores).map(([key, score]) => (
          <div key={key}>
            <div className="mb-1 flex items-center justify-between">
              <span className="text-sm font-medium text-gray-800">{key}</span>
              <span className="text-sm font-bold text-gray-900">{score}/100</span>
            </div>
            <div className="h-2 w-full rounded-full bg-gray-200">
              <div
                className={`${scoreColor(Number(score))} h-2 rounded-full`}
                style={{ width: `${score}%` }}
              />
            </div>
            {report.details[key] ? (
              <p className="mt-1 text-xs text-gray-600">{report.details[key]}</p>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
};

/**
 * Mobile-Optimized Vehicle Detail Page
 * Features:
 * - Full-screen swipeable image gallery
 * - Sticky deal-room CTA + share / wishlist
 * - Overview (glance + specs + features + seller notes)
 * - Mobile-friendly specs layout
 */
export const MobileVehicleDetail: React.FC<MobileVehicleDetailProps> = ({
  vehicle,
  onBack,
  comparisonList = [],
  onToggleCompare,
  onAddSellerRating,
  wishlist = [],
  onToggleWishlist,
  currentUser,
  onFlagContent,
  users = [],
  onViewSellerProfile,
  onStartChat,
  onRequestTestDrive,
  onRequestLogin,
  recommendations = [],
  onSelectVehicle,
  updateVehicle,
}) => {
  const { t } = useTranslation();
  const {
    vehicles: contextVehicles,
    comparisonCategory,
    addToast,
    runIfConfirmed,
    updateVehicle: updateVehicleFromContext,
    setSelectedVehicle,
  } = useApp();
  const ratingSuccessTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [showSellerRatingSuccess, setShowSellerRatingSuccess] = useState(false);
  const [showGallery, setShowGallery] = useState(false);
  const [showShareSheet, setShowShareSheet] = useState(false);
  const [showEMICalculator, setShowEMICalculator] = useState(false);
  const [showTestDriveForm, setShowTestDriveForm] = useState(false);
  const [testDriveDate, setTestDriveDate] = useState('');
  const [testDriveTime, setTestDriveTime] = useState('');
  const [isRequestingTestDrive, setIsRequestingTestDrive] = useState(false);
  const [activeTab, setActiveTab] = useState<
    'overview' | 'disclosure' | 'report' | 'vahan' | 'price'
  >('overview');
  const detailTabsRef = useRef<HTMLDivElement>(null);
  const detailTabButtonRefs = useRef<
    Partial<
      Record<'overview' | 'disclosure' | 'report' | 'vahan' | 'price', HTMLButtonElement | null>
    >
  >({});
  const [vehicleDealLead, setVehicleDealLead] = useState<DealLead | null>(null);
  const [ratingEligibility, setRatingEligibility] = useState<RatingEligibility | null>(null);
  const [ratingDealId, setRatingDealId] = useState<string | undefined>();

  const safeVehicle = useMemo(() => {
    const sellerEmail = resolveVehicleSellerEmail(vehicle, contextVehicles);
    const catalogMatch = findVehicleByIdentity(contextVehicles, vehicle.id, vehicle.databaseId);
    const enriched = enrichVehicleWithSellerInfo({ ...vehicle, sellerEmail }, users);
    const sellerDisclosureChecklist = enriched.sellerDisclosureChecklist?.items?.length
      ? enriched.sellerDisclosureChecklist
      : catalogMatch?.sellerDisclosureChecklist;
    const description =
      (enriched.description || '').trim() || (catalogMatch?.description || '').trim() || '';
    return {
      ...enriched,
      sellerDisclosureChecklist,
      vahanSnapshot: enriched.vahanSnapshot ?? catalogMatch?.vahanSnapshot,
      certifiedInspection: enriched.certifiedInspection ?? catalogMatch?.certifiedInspection,
      images: Array.isArray(enriched.images) ? enriched.images : [],
      features: Array.isArray(enriched.features) ? enriched.features : [],
      description,
      engine: enriched.engine || '',
      transmission: enriched.transmission || '',
      fuelType: enriched.fuelType || '',
      fuelEfficiency: enriched.fuelEfficiency || '',
      color: enriched.color || '',
      registrationYear: enriched.registrationYear || enriched.year,
      insuranceValidity: enriched.insuranceValidity || '',
      rto: enriched.rto || '',
      city: enriched.city || '',
      state: enriched.state || '',
      noOfOwners: enriched.noOfOwners || 1,
      displacement: enriched.displacement || '',
      groundClearance: enriched.groundClearance || '',
      bootSpace: enriched.bootSpace || '',
      averageRating: enriched.averageRating || 0,
      ratingCount: enriched.ratingCount || 0,
      sellerName: enriched.sellerName || '',
      sellerEmail,
      sellerBadges: enriched.sellerBadges || [],
      status: enriched.status || 'published',
      isFeatured: enriched.isFeatured || false,
      views: enriched.views || 0,
      inquiriesCount: enriched.inquiriesCount || 0,
    };
  }, [vehicle, contextVehicles, users]);

  useEffect(() => {
    let cancelled = false;
    const pk =
      getCanonicalPrimaryKey(vehicle) || String(vehicle.databaseId || vehicle.id || '').trim();
    if (!pk) return;
    void getPublishedVehicleDetail(pk, vehicle.databaseId).then(fresh => {
      if (cancelled || !fresh || !vehicleIdsEqual(fresh.id, vehicle.id)) return;
      const hasUseful =
        Boolean(fresh.sellerDisclosureChecklist?.items?.length) ||
        Boolean(fresh.certifiedInspection) ||
        Boolean(fresh.description?.trim()) ||
        Boolean(fresh.vahanSnapshot);
      if (!hasUseful) return;
      setSelectedVehicle(prev => {
        if (!prev || !vehicleIdsEqual(prev.id, fresh.id)) return prev;
        const merged: Vehicle = {
          ...prev,
          sellerDisclosureChecklist:
            fresh.sellerDisclosureChecklist ?? prev.sellerDisclosureChecklist,
          certifiedInspection: fresh.certifiedInspection ?? prev.certifiedInspection,
          vahanSnapshot: fresh.vahanSnapshot ?? prev.vahanSnapshot,
          description: (fresh.description || '').trim() || prev.description,
          images:
            Array.isArray(fresh.images) && fresh.images.length > (prev.images?.length || 0)
              ? fresh.images
              : prev.images,
        };
        try {
          sessionStorage.setItem('selectedVehicle', stringifyVehicleForSession(merged));
        } catch {
          /* ignore */
        }
        return merged;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [vehicle.id, vehicle.databaseId, setSelectedVehicle]);

  useTrackVehicleView(vehicle, {
    currentUser,
    updateVehicle: updateVehicle ?? updateVehicleFromContext,
  });

  const translatedDescription = useTranslatedText(safeVehicle.description);
  const translatedFeatures = useTranslatedArray(safeVehicle.features as string[]);
  const translatedFields = useTranslatedFields({
    fuelType: safeVehicle.fuelType,
    transmission: safeVehicle.transmission,
    color: safeVehicle.color,
    city: safeVehicle.city,
    state: safeVehicle.state,
    engine: safeVehicle.engine,
    displacement: safeVehicle.displacement,
  });

  const seller = useMemo(() => {
    if (!safeVehicle.sellerEmail) return undefined;
    const normalizedSellerEmail = safeVehicle.sellerEmail.toLowerCase().trim();
    return users.find(u => {
      if (!u || !u.email) return false;
      return u.email.toLowerCase().trim() === normalizedSellerEmail;
    });
  }, [users, safeVehicle.sellerEmail]);

  const sellerProfileEmail = useMemo(() => {
    const direct = (safeVehicle.sellerEmail || seller?.email || '').toLowerCase().trim();
    if (direct) return direct;

    const name = (seller?.dealershipName || seller?.name || safeVehicle.sellerName || '')
      .trim()
      .toLowerCase();
    if (!name || name === 'seller') return '';

    const byName = users.find(u => {
      if (!u?.email) return false;
      const dealership = u.dealershipName?.toLowerCase().trim();
      const userName = u.name?.toLowerCase().trim();
      return dealership === name || userName === name;
    });
    return byName?.email?.toLowerCase().trim() || '';
  }, [safeVehicle.sellerEmail, safeVehicle.sellerName, seller, users]);

  const handleViewSellerProfile = () => {
    if (!sellerProfileEmail) return;
    onViewSellerProfile(sellerProfileEmail);
  };

  const isComparing = comparisonList.includes(safeVehicle.id);
  const isCompareDisabled = isCompareDisabledForVehicle(
    safeVehicle,
    comparisonList,
    comparisonCategory
  );
  const isInWishlist = wishlist.includes(safeVehicle.id);
  const canRate = Boolean(ratingEligibility?.canRateSeller);
  const isDealerSeller = Boolean(seller?.dealershipName);
  const showStaffPick = seller ? isRerideStaffPick(seller.rerideRecommended) : false;
  const insuranceGlance = (() => {
    const formatted = formatInsuranceValidity(
      safeVehicle.insuranceValidity,
      safeVehicle.year || safeVehicle.registrationYear
    );
    if (!formatted) return t('vehicle.detail.insurance.notSpecified');
    if (formatted === INSURANCE_INVALID_DATE_TOKEN)
      return t('vehicle.detail.insurance.invalidDate');
    return formatted;
  })();

  useEffect(() => {
    if (!currentUser?.email) {
      setRatingEligibility(null);
      setRatingDealId(undefined);
      return;
    }
    void fetchRatingEligibility(safeVehicle.databaseId || safeVehicle.id)
      .then(({ eligibility, dealId }) => {
        setRatingEligibility(eligibility);
        setRatingDealId(dealId);
      })
      .catch(() => setRatingEligibility(null));
  }, [currentUser?.email, safeVehicle.id, safeVehicle.databaseId]);

  const handleRateSeller = async (rating: number) => {
    if (ratingDealId) {
      try {
        await submitPeerRating(ratingDealId, Number(rating));
        setShowSellerRatingSuccess(true);
        setRatingEligibility(prev => (prev ? { ...prev, canRateSeller: false } : prev));
      } catch (e) {
        addToast(e instanceof Error ? e.message : 'Could not submit rating', 'error');
        return;
      }
    } else if (onAddSellerRating && safeVehicle.sellerEmail) {
      onAddSellerRating(safeVehicle.sellerEmail, Number(rating));
      setShowSellerRatingSuccess(true);
    } else {
      return;
    }
    if (ratingSuccessTimeoutRef.current) {
      clearTimeout(ratingSuccessTimeoutRef.current);
    }
    ratingSuccessTimeoutRef.current = setTimeout(() => setShowSellerRatingSuccess(false), 3000);
  };

  const handleFlagClick = () => {
    if (!onFlagContent) return;
    void runIfConfirmed(
      'Are you sure you want to report this listing for review by an administrator?',
      () => {
        const reason = window.prompt(
          'Please provide a reason for reporting this listing (optional):'
        );
        if (reason !== null) {
          onFlagContent('vehicle', safeVehicle.id, reason || 'No reason provided');
        }
      }
    );
  };

  const formatCurrency = (value: number) => {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(value);
  };

  const handleChat = async () => {
    await Promise.resolve(onStartChat(safeVehicle));
    if (currentUser?.email) {
      try {
        const lead = await getDealLead({ vehicleId: safeVehicle.id });
        setVehicleDealLead(lead);
      } catch {
        /* ignore */
      }
    }
  };

  const handleRequestTestDriveSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!onRequestTestDrive || !testDriveDate || !testDriveTime || isRequestingTestDrive) return;
    setIsRequestingTestDrive(true);
    try {
      await Promise.resolve(
        onRequestTestDrive(safeVehicle, {
          date: testDriveDate,
          time: testDriveTime,
        })
      );
      setShowTestDriveForm(false);
      if (currentUser?.email) {
        await refreshVehicleDealLead();
      }
    } finally {
      setIsRequestingTestDrive(false);
    }
  };

  const refreshVehicleDealLead = useCallback(async () => {
    if (!currentUser?.email || safeVehicle.id == null) {
      setVehicleDealLead(null);
      return;
    }
    try {
      const lead = await getDealLead({ vehicleId: safeVehicle.id });
      setVehicleDealLead(lead);
    } catch {
      setVehicleDealLead(null);
    }
  }, [currentUser?.email, safeVehicle.id]);

  useEffect(() => {
    void refreshVehicleDealLead();
  }, [refreshVehicleDealLead]);

  const handleShare = () => {
    setShowShareSheet(true);
  };

  const filteredRecommendations = useMemo(() => {
    const list = Array.isArray(recommendations) ? recommendations : [];
    return list.filter(rec => rec.id !== safeVehicle.id).slice(0, 3);
  }, [recommendations, safeVehicle.id]);

  const similarVehiclesForPricing = useMemo(() => {
    const pool = [...(contextVehicles || []), ...(recommendations || [])];
    const seen = new Set<number>();
    const deduped = pool.filter(v => {
      if (!v || v.id === safeVehicle.id || v.status !== 'published') return false;
      if (seen.has(v.id)) return false;
      seen.add(v.id);
      return true;
    });
    return findSimilarVehicles(safeVehicle, deduped).slice(0, 20);
  }, [contextVehicles, recommendations, safeVehicle]);

  const openPriceTab = () => {
    setActiveTab('price');
    detailTabsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const openChecklistTab = () => {
    if (!hasSellerDisclosureReport(safeVehicle)) return;
    setActiveTab('disclosure');
    detailTabsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  useEffect(() => {
    setActiveTab('overview');
    setShowGallery(false);
    setShowShareSheet(false);
    setShowEMICalculator(false);
    setShowTestDriveForm(false);
    setTestDriveDate('');
    setTestDriveTime('');
    setVehicleDealLead(null);
    scrollAppToTop();
    requestAnimationFrame(() => scrollAppToTop());
  }, [vehicle.id]);

  useEffect(() => {
    detailTabButtonRefs.current[activeTab]?.scrollIntoView({
      behavior: 'smooth',
      inline: 'center',
      block: 'nearest',
    });
  }, [activeTab]);

  // Calculate EMI for display using shared marketplace formula
  const baseEMI = useMemo(() => calculateMonthlyEmi(safeVehicle.price), [safeVehicle.price]);

  const listingAvailable = isListingAvailable(safeVehicle);

  const followersForSeller = safeVehicle.sellerEmail
    ? getFollowersCount(seller?.email || safeVehicle.sellerEmail)
    : 0;

  const testDriveCta = testDriveBookingState(vehicleDealLead);

  /** Portaled to body: PageTransition/framer-motion uses transform, which breaks `fixed` inside scroll main. */
  const contactToolbar =
    typeof document !== 'undefined'
      ? createPortal(
          <div className="fixed inset-x-0 bottom-0 z-[90] border-t border-gray-200/90 bg-white/85 pb-[max(12px,env(safe-area-inset-bottom,0px))] shadow-[0_-8px_32px_rgba(0,0,0,0.12)] backdrop-blur-xl">
            {vehicleDealLead ? (
              <div className="border-b border-gray-100 px-4 pb-1 pt-2">
                <DealStageChip lead={vehicleDealLead} />
                <button
                  type="button"
                  onClick={() => void handleChat()}
                  className="mt-1 text-xs font-semibold text-blue-700"
                >
                  {t('vehicle.detail.viewDealTimeline', { defaultValue: 'View deal timeline' })}
                </button>
              </div>
            ) : null}
            {onRequestTestDrive && listingAvailable && testDriveCta === 'available' ? (
              <div className="border-b border-gray-100 px-4 py-2">
                {showTestDriveForm ? (
                  <form className="space-y-2" onSubmit={handleRequestTestDriveSubmit}>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="block">
                        <span className="mb-1 block text-[11px] font-semibold text-gray-700">
                          {t('vehicle.detail.testDriveDate', { defaultValue: 'Date' })}
                        </span>
                        <input
                          type="date"
                          value={testDriveDate}
                          min={new Date().toISOString().slice(0, 10)}
                          onChange={event => setTestDriveDate(event.target.value)}
                          className="w-full rounded-lg border border-orange-200 bg-white px-2 py-2 text-sm text-gray-900 focus:border-orange-400 focus:outline-none focus:ring-2 focus:ring-orange-100"
                          required
                        />
                      </label>
                      <label className="block">
                        <span className="mb-1 block text-[11px] font-semibold text-gray-700">
                          {t('vehicle.detail.testDriveTime', { defaultValue: 'Time' })}
                        </span>
                        <input
                          type="time"
                          value={testDriveTime}
                          onChange={event => setTestDriveTime(event.target.value)}
                          className="w-full rounded-lg border border-orange-200 bg-white px-2 py-2 text-sm text-gray-900 focus:border-orange-400 focus:outline-none focus:ring-2 focus:ring-orange-100"
                          required
                        />
                      </label>
                    </div>
                    <div className="grid grid-cols-[1fr_auto] gap-2">
                      <button
                        type="submit"
                        disabled={!testDriveDate || !testDriveTime || isRequestingTestDrive}
                        className="rounded-lg bg-orange-500 px-3 py-2 text-sm font-bold text-white disabled:opacity-60"
                      >
                        {isRequestingTestDrive
                          ? t('common.sending', { defaultValue: 'Sending...' })
                          : t('vehicle.detail.sendTestDriveRequest', {
                              defaultValue: 'Send request',
                            })}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowTestDriveForm(false)}
                        className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-semibold text-gray-700"
                      >
                        {t('common.cancel', { defaultValue: 'Cancel' })}
                      </button>
                    </div>
                  </form>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowTestDriveForm(true)}
                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-orange-200 bg-orange-50 px-3 py-2 text-sm font-bold text-orange-600 active:scale-[0.99]"
                  >
                    <svg
                      className="h-4 w-4"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                      aria-hidden
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M8 7V3m8 4V3M5 11h14M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"
                      />
                    </svg>
                    {t('vehicle.detail.bookTestDrive')}
                  </button>
                )}
              </div>
            ) : onRequestTestDrive && listingAvailable && testDriveCta === 'locked' ? (
              <p className="border-b border-gray-100 px-4 py-2 text-xs text-slate-600">
                {t('vehicle.detail.testDriveLocked')}
              </p>
            ) : null}
            <div
              className="flex gap-3 px-4 pt-3"
              role="toolbar"
              aria-label={t('vehicle.detail.contactActions')}
            >
              <button
                type="button"
                data-testid="start-tracked-deal"
                onClick={e => {
                  e.preventDefault();
                  e.stopPropagation();
                  handleChat();
                }}
                className="flex w-full flex-col items-center justify-center gap-0.5 rounded-xl bg-[#FF6B35] py-2.5 text-base font-semibold text-white shadow-sm transition-colors hover:bg-[#E85A28] active:scale-[0.99]"
                style={{ minHeight: '52px' }}
              >
                <span className="flex items-center gap-2">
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
                      d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"
                    />
                  </svg>
                  {vehicleDealLead
                    ? t('vehicle.detail.openDealRoom', { defaultValue: 'Deal room' })
                    : t('vehicle.detail.chatWithSeller')}
                </span>
                {!currentUser && (
                  <span className="text-[10px] font-medium leading-tight text-white/90">
                    {t('vehicle.detail.loginToChatWithSeller')}
                  </span>
                )}
              </button>
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <div className="relative z-0 w-full bg-gray-50 pb-[calc(5.75rem+env(safe-area-inset-bottom,0px))]">
      <div className="border-b border-gray-100 bg-white px-3 py-2">
        <button
          type="button"
          onClick={onBack}
          className="-ml-1 flex h-10 w-10 items-center justify-center rounded-full active:bg-gray-100"
          aria-label={t('common.back')}
        >
          <svg
            className="h-6 w-6 text-gray-800"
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
        </button>
      </div>

      {/* Image Gallery Header — contain (not cover) so wide listing photos aren't cropped */}
      <div className="relative flex aspect-[16/10] max-h-[min(42vh,300px)] w-full max-w-full items-center justify-center overflow-hidden bg-gray-100">
        <img
          src={getFirstValidImage(safeVehicle.images, safeVehicle.id)}
          alt={`${safeVehicle.make} ${safeVehicle.model}`}
          className="h-full max-h-full w-full max-w-full object-contain object-center"
          loading="eager"
          decoding="async"
          fetchPriority="high"
          onClick={() => setShowGallery(true)}
          onError={e => swapToPlaceholderOnError(e.currentTarget)}
        />
        {safeVehicle.images.length > 1 && (
          <div className="absolute bottom-4 left-1/2 z-20 -translate-x-1/2 transform rounded-full bg-black/50 px-4 py-2 text-sm text-white backdrop-blur-sm">
            {t('vehicle.detail.photosTap', { count: safeVehicle.images.length })}
          </div>
        )}
      </div>

      {/* Content - Below Images with no overlap */}
      <div className="relative z-10 space-y-4 px-4 pb-6">
        {/* Vehicle Details Card */}
        <div className="rounded-2xl bg-white px-4 pb-4 pt-6 shadow-sm">
          <div className="mb-3 flex items-start justify-between">
            <div className="flex-1">
              <h1 className="mb-1 text-2xl font-bold text-gray-900">
                {safeVehicle.year} {safeVehicle.make} {safeVehicle.model}
              </h1>
              <div className="mb-2 flex flex-wrap gap-2">
                <ListingTrustStatusBar vehicle={safeVehicle} metOnly />
                <ListingTrustChips vehicle={safeVehicle} seller={seller} />
                <ListingStockBadge vehicle={safeVehicle} size="md" />
                <VerificationBadge vehicle={safeVehicle} />
              </div>
              {safeVehicle.variant && (
                <p className="mb-2 text-sm text-gray-600">{safeVehicle.variant}</p>
              )}
              {safeVehicle.price > 0 && (
                <p className="mb-1.5 text-xl font-bold text-reride-orange" data-no-translate>
                  {formatCurrency(safeVehicle.price)}
                </p>
              )}
              {/* Key Specs */}
              <div className="mb-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-gray-600">
                <span className="whitespace-nowrap">
                  {safeVehicle.mileage.toLocaleString('en-IN')} km
                </span>
                <span>•</span>
                <span className="whitespace-nowrap" data-no-translate>
                  {translatedFields.fuelType}
                </span>
                <span>•</span>
                <span className="whitespace-nowrap" data-no-translate>
                  {translatedFields.transmission}
                </span>
              </div>
              {/* Location */}
              {(safeVehicle.city || safeVehicle.location) && (
                <div className="flex items-center gap-1 text-sm text-gray-600">
                  <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"
                    />
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M15 11a3 3 0 11-6 0 3 3 0 016 0z"
                    />
                  </svg>
                  <span data-no-translate>
                    {translatedFields.city || safeVehicle.location}
                    {translatedFields.state ? `, ${translatedFields.state}` : ''}
                  </span>
                  {safeVehicle.city && <span className="text-gray-400">&gt;</span>}
                </div>
              )}
            </div>
            {/* Action Icons */}
            <div className="ml-2 flex gap-1">
              <button
                type="button"
                onClick={() => onToggleCompare(safeVehicle.id)}
                disabled={isCompareDisabled}
                className={`rounded-full p-2 ${
                  isComparing ? 'bg-blue-50 text-[#1E88E5]' : 'text-gray-400'
                } ${isCompareDisabled ? 'opacity-50' : ''}`}
                style={{ minWidth: '44px', minHeight: '44px' }}
                aria-label={
                  isComparing ? t('vehicle.detail.comparing') : t('vehicle.detail.compare')
                }
                aria-pressed={isComparing}
              >
                <svg
                  className="h-6 w-6"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                  aria-hidden
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4"
                  />
                </svg>
              </button>
              <button
                type="button"
                onClick={() => onToggleWishlist(safeVehicle.id)}
                className="p-2"
                style={{ minWidth: '44px', minHeight: '44px' }}
                aria-label={
                  isInWishlist ? t('vehicle.card.wishlistRemove') : t('vehicle.card.wishlistAdd')
                }
              >
                <svg
                  className={`h-6 w-6 ${isInWishlist ? 'fill-red-500 text-red-500' : 'text-gray-400'}`}
                  fill={isInWishlist ? 'currentColor' : 'none'}
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z"
                  />
                </svg>
              </button>
              <button
                type="button"
                onClick={handleShare}
                className="p-2"
                style={{ minWidth: '44px', minHeight: '44px' }}
                aria-label={t('vehicle.detail.share', { defaultValue: 'Share' })}
              >
                <svg
                  className="h-6 w-6 text-gray-400"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z"
                  />
                </svg>
              </button>
            </div>
          </div>
        </div>

        {/* Seller Information Card */}
        <div className="rounded-2xl bg-white p-4 shadow-sm">
          {(seller || safeVehicle.sellerName || safeVehicle.sellerEmail) && (
            <button
              type="button"
              onClick={handleViewSellerProfile}
              disabled={!sellerProfileEmail}
              className={`-m-1 mb-3 flex w-full items-center gap-3 rounded-xl p-1 text-left transition-colors ${
                sellerProfileEmail ? 'active:bg-gray-50' : ''
              }`}
            >
              <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-orange-500 shadow-sm ring-1 ring-slate-200">
                <div
                  className="absolute inset-0 flex items-center justify-center text-lg font-bold text-white"
                  aria-hidden
                >
                  {seller?.name?.charAt(0).toUpperCase() ||
                    seller?.dealershipName?.charAt(0).toUpperCase() ||
                    safeVehicle.sellerName?.charAt(0).toUpperCase() ||
                    safeVehicle.sellerEmail?.charAt(0).toUpperCase() ||
                    'S'}
                </div>
                {seller?.logoUrl || seller?.avatarUrl ? (
                  <img
                    src={seller.logoUrl || seller.avatarUrl}
                    alt=""
                    className="relative h-full w-full object-cover"
                  />
                ) : null}
              </div>
              <div className="min-w-0 flex-1">
                {isDealerSeller && seller?.isVerified ? (
                  <span className="mb-0.5 inline-flex rounded-full bg-slate-900/80 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
                    {t('vehicle.detail.verifiedDealer', { defaultValue: 'Verified Dealer' })}
                  </span>
                ) : null}
                <h3 className="truncate font-semibold text-gray-900">
                  {seller?.dealershipName ||
                    seller?.name ||
                    safeVehicle.sellerName ||
                    t('vehicle.card.sellerFallback')}
                </h3>
                <p className="text-sm text-gray-600">
                  {isDealerSeller
                    ? t('vehicle.detail.dealership', { defaultValue: 'Dealership' })
                    : t('vehicle.detail.individualSeller', { defaultValue: 'Individual seller' })}
                  {showStaffPick
                    ? ` · ${t('vehicle.detail.staffPick', { defaultValue: 'ReRide pick' })}`
                    : ''}
                  {` · ${followersForSeller} ${t('vehicle.detail.followers')}`}
                </p>
              </div>
              {sellerProfileEmail ? (
                <span className="flex flex-shrink-0 items-center gap-0.5 text-sm font-semibold text-orange-500">
                  {t('vehicle.detail.viewProfile')}
                  <svg
                    className="h-4 w-4"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                    aria-hidden
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M9 5l7 7-7 7"
                    />
                  </svg>
                </span>
              ) : null}
            </button>
          )}
          {sellerProfileEmail ? (
            <button
              type="button"
              onClick={handleViewSellerProfile}
              className="mb-1 w-full rounded-xl border-2 border-orange-200 bg-orange-50 py-2.5 text-sm font-semibold text-orange-600"
            >
              {t('vehicle.detail.viewSellerPage', { defaultValue: 'View seller page' })}
            </button>
          ) : null}
          {!currentUser && (
            <p className="-mt-1 mb-0 text-center text-xs text-gray-500">
              {t('vehicle.detail.signInToMessageSeller')}
            </p>
          )}
        </div>

        {/* Pricing Card */}
        <div className="rounded-2xl bg-white p-4 shadow-sm">
          <div className="mb-2 flex items-start justify-between">
            <div className="flex items-center gap-2">
              <span className="text-sm text-gray-600">
                {t('vehicle.detail.price.fixedOnRoadPrice')}
              </span>
              <svg
                className="h-4 w-4 text-gray-400"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                />
              </svg>
            </div>
          </div>
          <div className="mb-2">
            <span className="text-3xl font-bold text-[#FF6B35]">
              {formatCurrency(safeVehicle.price)}
            </span>
          </div>

          {/* EMI Information */}
          <div className="mb-3 flex items-center justify-between">
            <div>
              <p className="mb-1 text-sm text-gray-600">{t('vehicle.detail.price.monthlyEmi')}</p>
              <p className="text-xl font-bold text-[#FF6B35]">{formatCurrency(baseEMI)}/m</p>
            </div>
            <button
              onClick={() => setShowEMICalculator(true)}
              className="text-sm font-semibold text-orange-500"
            >
              {t('vehicle.detail.price.calculateEmi')}
            </button>
          </div>

          <div className="mt-3">
            <PriceInsights
              vehicle={safeVehicle}
              similarVehicles={similarVehiclesForPricing}
              compact
              compactHidePrice
              onViewFullAnalysis={openPriceTab}
            />
          </div>
        </div>

        {hasSellerDisclosureReport(safeVehicle) ? (
          <button
            type="button"
            onClick={openChecklistTab}
            className="flex w-full items-center justify-center gap-2 rounded-2xl border border-gray-200 bg-white px-3 py-3 text-sm font-semibold text-gray-800 shadow-sm"
          >
            <span
              className="inline-flex h-5 w-5 items-center justify-center rounded bg-[#E53935] text-[11px] font-bold text-white"
              aria-hidden
            >
              A
            </span>
            {t('vehicle.detail.checklist', { defaultValue: 'Checklist' })}
          </button>
        ) : null}

        {/* Additional Details Section */}
        <div className="rounded-2xl bg-white p-4 shadow-sm" ref={detailTabsRef}>
          <div className="scrollbar-hide -mx-4 mb-4 overflow-x-auto border-b border-gray-200 px-4">
            <div
              role="tablist"
              aria-label={t('vehicle.detail.tabsAria', {
                defaultValue: 'Vehicle specifications and inspection',
              })}
              className="flex min-w-max gap-1"
            >
              {(['overview', 'disclosure', 'report', 'vahan', 'price'] as const)
                .filter(tab => {
                  if (tab === 'price') return PRICE_ANALYSIS_ENABLED;
                  if (tab === 'disclosure') return hasSellerDisclosureReport(safeVehicle);
                  if (tab === 'report') return Boolean(safeVehicle.certifiedInspection);
                  return true;
                })
                .map(tab => {
                  const label =
                    tab === 'overview'
                      ? t('vehicle.detail.tabs.overview')
                      : tab === 'disclosure'
                        ? t('vehicle.detail.tabs.disclosure')
                        : tab === 'report'
                          ? t('vehicle.detail.tabs.report')
                          : tab === 'vahan'
                            ? t('vehicle.detail.tabs.vahan')
                            : t('vehicle.detail.tabs.price', 'Price');
                  return (
                    <button
                      key={tab}
                      ref={el => {
                        detailTabButtonRefs.current[tab] = el;
                      }}
                      type="button"
                      role="tab"
                      id={`mobile-vehicle-tab-${tab}`}
                      aria-selected={activeTab === tab}
                      aria-controls="mobile-vehicle-detail-tabpanel"
                      onClick={() => setActiveTab(tab)}
                      className={`relative flex-shrink-0 whitespace-nowrap px-3 py-3 text-xs font-semibold uppercase transition-colors ${
                        activeTab === tab ? 'text-orange-500' : 'text-gray-600'
                      }`}
                    >
                      {label}
                      {activeTab === tab && (
                        <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-orange-500" />
                      )}
                    </button>
                  );
                })}
            </div>
          </div>

          <div
            id="mobile-vehicle-detail-tabpanel"
            role="tabpanel"
            aria-labelledby={`mobile-vehicle-tab-${activeTab}`}
          >
            {activeTab === 'overview' && (
              <div className="space-y-5">
                <MobileVehicleTrustStrip />
                <div>
                  <h3 className="mb-3 text-base font-semibold text-slate-900">
                    {t('vehicle.detail.atAGlance', { defaultValue: 'At a glance' })}
                  </h3>
                  <div className="grid grid-cols-2 gap-3">
                    <SpecCard label={t('vehicle.year')} value={safeVehicle.year?.toString()} />
                    <SpecCard
                      label={t('vehicle.spec.registrationYear')}
                      value={
                        safeVehicle.registrationYear?.toString() || safeVehicle.year?.toString()
                      }
                    />
                    <SpecCard label={t('vehicle.fuel')} value={translatedFields.fuelType} />
                    <SpecCard
                      label={t('vehicle.mileage')}
                      value={`${(safeVehicle.mileage ?? 0).toLocaleString('en-IN')} km`}
                    />
                    <SpecCard
                      label={t('vehicle.transmission')}
                      value={translatedFields.transmission}
                    />
                    <SpecCard
                      label={t('vehicle.spec.ownersShort')}
                      value={safeVehicle.noOfOwners?.toString() || '1'}
                    />
                    <SpecCard label={t('vehicle.detail.specs.insurance')} value={insuranceGlance} />
                    <SpecCard
                      label={t('vehicle.detail.specs.rto')}
                      value={safeVehicle.rto || t('common.notAvailable')}
                    />
                  </div>
                </div>
                <VehicleFeatureSpecsPanel
                  density="compact"
                  omitGlanceDuplicates
                  specs={{
                    engine: translatedFields.engine,
                    displacement: translatedFields.displacement,
                    transmission: translatedFields.transmission,
                    fuelType: translatedFields.fuelType,
                    fuelEfficiency: safeVehicle.fuelEfficiency,
                    groundClearance: safeVehicle.groundClearance,
                    bootSpace: safeVehicle.bootSpace,
                    color: translatedFields.color,
                  }}
                  features={translatedFeatures}
                />
                {safeVehicle.description ? (
                  <VehicleDescriptionDisplay
                    text={translatedDescription}
                    density="compact"
                    heading={t('vehicle.detail.sellerNotes', { defaultValue: 'Seller notes' })}
                  />
                ) : null}
                {seller ? (
                  <div className="rounded-xl border border-purple-200 bg-gradient-to-br from-purple-50 to-blue-50 p-4">
                    <h3 className="mb-2 text-base font-bold text-gray-900">
                      {t('vehicle.detail.financePartners.title')}
                    </h3>
                    {seller.partnerBanks && seller.partnerBanks.length > 0 ? (
                      <>
                        <p className="mb-3 text-xs text-gray-600">
                          {t('vehicle.detail.financePartners.description')}
                        </p>
                        <ul className="grid grid-cols-2 gap-2">
                          {seller.partnerBanks.map(bank => (
                            <li
                              key={bank}
                              className="rounded-lg border border-purple-200 bg-white px-2.5 py-2 text-center text-xs font-semibold text-purple-700"
                            >
                              {bank}
                            </li>
                          ))}
                        </ul>
                      </>
                    ) : (
                      <p className="text-xs text-gray-500">
                        {t('vehicle.detail.financePartners.none')}
                      </p>
                    )}
                  </div>
                ) : null}
              </div>
            )}

            {activeTab === 'disclosure' && hasSellerDisclosureReport(safeVehicle) && (
              <div className="space-y-4">
                <SellerDisclosureDisplay
                  checklist={safeVehicle.sellerDisclosureChecklist}
                  category={safeVehicle.category}
                  vahanSnapshot={safeVehicle.vahanSnapshot}
                />
              </div>
            )}

            {activeTab === 'report' && safeVehicle.certifiedInspection && (
              <div className="space-y-4">
                <MobileCertifiedInspectionReport report={safeVehicle.certifiedInspection} />
              </div>
            )}

            {activeTab === 'vahan' && (
              <div className="space-y-6">
                {/* Show login prompt for non-logged-in users */}
                {!currentUser ? (
                  <div className="space-y-5">
                    <div className="rounded-xl border border-purple-200 bg-purple-50 p-4">
                      <p className="font-semibold text-gray-900">
                        {t('vehicle.detail.vahan.loginRequired')}
                      </p>
                      <p className="mt-1 text-sm text-gray-600">
                        {t('vehicle.detail.vahan.loginDescription')}
                      </p>
                      <button
                        type="button"
                        onClick={onRequestLogin}
                        className="mt-3 inline-flex items-center gap-2 rounded-lg bg-[#FF6B35] px-5 py-2.5 text-sm font-bold text-white"
                      >
                        {t('vehicle.detail.vahan.loginButton')}
                      </button>
                    </div>
                    <div>
                      <h4 className="mb-3 text-base font-semibold text-gray-900">
                        {t('vehicle.detail.vahan.ownershipStatus')}
                      </h4>
                      <dl className="grid grid-cols-1 gap-3 rounded-lg bg-gray-50 p-3">
                        <div>
                          <dt className="text-xs text-gray-500">
                            {t('vehicle.detail.vahan.registeredState')}
                          </dt>
                          <dd className="text-sm font-medium text-gray-900">
                            {safeVehicle.state || '—'}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-xs text-gray-500">
                            {t('vehicle.detail.vahan.rtoOffice')}
                          </dt>
                          <dd className="text-sm font-medium text-gray-900">
                            {safeVehicle.rto || '—'}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-xs text-gray-500">
                            {t('vehicle.detail.vahan.registrationDate')}
                          </dt>
                          <dd className="text-sm font-medium text-gray-900">
                            {safeVehicle.registrationYear
                              ? String(safeVehicle.registrationYear)
                              : '—'}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-xs text-gray-500">
                            {t('vehicle.detail.vahan.numberOfOwners')}
                          </dt>
                          <dd className="text-sm font-medium text-gray-900">
                            {safeVehicle.noOfOwners ? String(safeVehicle.noOfOwners) : '—'}
                          </dd>
                        </div>
                      </dl>
                    </div>
                    <div>
                      <h4 className="mb-3 text-base font-semibold text-gray-900">
                        {t('vehicle.detail.vahan.registrationDetails')}
                      </h4>
                      <dl className="grid grid-cols-1 gap-3 rounded-lg bg-gray-50 p-3">
                        {[
                          t('vehicle.detail.vahan.registrationNumber'),
                          t('vehicle.detail.vahan.engineNumber'),
                          t('vehicle.detail.vahan.chassisNumber'),
                        ].map(label => (
                          <div key={label}>
                            <dt className="text-xs text-gray-500">{label}</dt>
                            <dd className="mt-0.5 flex items-center gap-1.5">
                              <span
                                className="select-none text-sm font-medium text-gray-700 blur-sm"
                                aria-hidden
                              >
                                XX00XX0000
                              </span>
                              <svg
                                xmlns="http://www.w3.org/2000/svg"
                                className="h-4 w-4 text-gray-400"
                                fill="none"
                                viewBox="0 0 24 24"
                                stroke="currentColor"
                                aria-hidden
                              >
                                <path
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  strokeWidth={2}
                                  d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"
                                />
                              </svg>
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  </div>
                ) : (
                  <>
                    {/* Vahan Header - Check if actually verified */}
                    {(() => {
                      const isVahanVerified = !!(
                        safeVehicle as Vehicle & { vahanVerifiedAt?: string }
                      ).vahanVerifiedAt;
                      return (
                        <>
                          <div className="flex items-center gap-3 border-b border-gray-200 pb-4">
                            <div
                              className={`flex h-10 w-10 items-center justify-center rounded-full ${isVahanVerified ? 'bg-green-100' : 'bg-amber-100'}`}
                            >
                              {isVahanVerified ? (
                                <svg
                                  xmlns="http://www.w3.org/2000/svg"
                                  className="h-5 w-5 text-green-600"
                                  viewBox="0 0 20 20"
                                  fill="currentColor"
                                >
                                  <path
                                    fillRule="evenodd"
                                    d="M2.166 4.999A11.954 11.954 0 0010 1.944 11.954 11.954 0 0017.834 5c.11.65.166 1.32.166 2.001 0 5.225-3.34 9.67-8 11.317C5.34 16.67 2 12.225 2 7c0-.682.057-1.35.166-2.001zm11.541 3.708a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z"
                                    clipRule="evenodd"
                                  />
                                </svg>
                              ) : (
                                <svg
                                  xmlns="http://www.w3.org/2000/svg"
                                  className="h-5 w-5 text-amber-600"
                                  viewBox="0 0 20 20"
                                  fill="currentColor"
                                >
                                  <path
                                    fillRule="evenodd"
                                    d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z"
                                    clipRule="evenodd"
                                  />
                                </svg>
                              )}
                            </div>
                            <div className="flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <h3 className="text-lg font-semibold text-gray-900">
                                  {t('vehicle.detail.vahan.title')}
                                </h3>
                                {isVahanVerified ? (
                                  <span className="inline-flex items-center rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-800">
                                    {t('vehicle.detail.vahan.verified')}
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
                                    {t('vehicle.detail.vahan.notVerified')}
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-gray-500">
                                {isVahanVerified
                                  ? t('vehicle.detail.vahan.subtitle')
                                  : t('vehicle.detail.vahan.sellerProvided')}
                              </p>
                            </div>
                          </div>

                          {/* Not Verified Warning Banner */}
                          {!isVahanVerified && (
                            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3">
                              <svg
                                xmlns="http://www.w3.org/2000/svg"
                                className="mt-0.5 h-4 w-4 flex-shrink-0 text-amber-600"
                                viewBox="0 0 20 20"
                                fill="currentColor"
                              >
                                <path
                                  fillRule="evenodd"
                                  d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z"
                                  clipRule="evenodd"
                                />
                              </svg>
                              <div>
                                <p className="text-xs font-medium text-amber-800">
                                  {t('vehicle.detail.vahan.notVerifiedTitle')}
                                </p>
                                <p className="mt-0.5 text-xs text-amber-700">
                                  {t('vehicle.detail.vahan.notVerifiedDescription')}
                                </p>
                              </div>
                            </div>
                          )}
                        </>
                      );
                    })()}

                    {/* Registration Details */}
                    <div className="rounded-xl bg-gray-50 p-4">
                      <h4 className="mb-3 flex items-center gap-2 text-sm font-semibold text-gray-900">
                        <svg
                          xmlns="http://www.w3.org/2000/svg"
                          className="h-4 w-4 text-[#FF6B35]"
                          viewBox="0 0 20 20"
                          fill="currentColor"
                        >
                          <path d="M4 4a2 2 0 012-2h4.586A2 2 0 0112 2.586L15.414 6A2 2 0 0116 7.414V16a2 2 0 01-2 2H6a2 2 0 01-2-2V4z" />
                        </svg>
                        {t('vehicle.detail.vahan.registrationDetails')}
                      </h4>
                      {/* Check if seller has provided Vahan verification details */}
                      {(() => {
                        const extVehicle = safeVehicle as Vehicle & {
                          registrationNumber?: string;
                          engineNumber?: string;
                          chassisNumber?: string;
                        };
                        const hasVahanDetails =
                          extVehicle.registrationNumber ||
                          extVehicle.engineNumber ||
                          extVehicle.chassisNumber;

                        if (!hasVahanDetails) {
                          return (
                            <div className="rounded-lg border border-gray-200 bg-gray-100 p-4 text-center">
                              <svg
                                xmlns="http://www.w3.org/2000/svg"
                                className="mx-auto mb-2 h-8 w-8 text-gray-400"
                                fill="none"
                                viewBox="0 0 24 24"
                                stroke="currentColor"
                              >
                                <path
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  strokeWidth={2}
                                  d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
                                />
                              </svg>
                              <p className="text-sm font-medium text-gray-600">
                                {t('vehicle.detail.vahan.noDetailsProvided')}
                              </p>
                              <p className="mt-1 text-xs text-gray-500">
                                {t('vehicle.detail.vahan.sellerNotProvided')}
                              </p>
                            </div>
                          );
                        }

                        return (
                          <div className="grid grid-cols-2 gap-3">
                            <SpecCard
                              label={t('vehicle.detail.vahan.registrationNumber')}
                              value={maskVehicleIdentifier(extVehicle.registrationNumber)}
                            />
                            <SpecCard
                              label={t('vehicle.detail.vahan.registrationDate')}
                              value={safeVehicle.registrationYear?.toString() || '-'}
                            />
                            <SpecCard
                              label={t('vehicle.detail.vahan.engineNumber')}
                              value={maskVehicleIdentifier(extVehicle.engineNumber)}
                            />
                            <SpecCard
                              label={t('vehicle.detail.vahan.chassisNumber')}
                              value={maskVehicleIdentifier(extVehicle.chassisNumber)}
                            />
                            <SpecCard
                              label={t('vehicle.detail.vahan.rtoOffice')}
                              value={safeVehicle.rto || '-'}
                            />
                            <SpecCard
                              label={t('vehicle.detail.vahan.registeredState')}
                              value={safeVehicle.state || '-'}
                            />
                          </div>
                        );
                      })()}
                    </div>

                    {/* Ownership & Insurance */}
                    <div className="rounded-xl bg-gray-50 p-4">
                      <h4 className="mb-3 flex items-center gap-2 text-sm font-semibold text-gray-900">
                        <svg
                          xmlns="http://www.w3.org/2000/svg"
                          className="h-4 w-4 text-[#FF6B35]"
                          viewBox="0 0 20 20"
                          fill="currentColor"
                        >
                          <path
                            fillRule="evenodd"
                            d="M10 9a3 3 0 100-6 3 3 0 000 6zm-7 9a7 7 0 1114 0H3z"
                            clipRule="evenodd"
                          />
                        </svg>
                        {t('vehicle.detail.vahan.ownershipStatus')}
                      </h4>
                      <div className="grid grid-cols-2 gap-3">
                        <SpecCard
                          label={t('vehicle.detail.vahan.numberOfOwners')}
                          value={
                            safeVehicle.noOfOwners
                              ? `${safeVehicle.noOfOwners}${safeVehicle.noOfOwners === 1 ? 'st' : safeVehicle.noOfOwners === 2 ? 'nd' : safeVehicle.noOfOwners === 3 ? 'rd' : 'th'} Owner`
                              : '-'
                          }
                        />
                        <SpecCard
                          label={t('vehicle.detail.vahan.insuranceValidity')}
                          value={
                            safeVehicle.insuranceValidity ||
                            t('vehicle.detail.insurance.notSpecified')
                          }
                        />
                        <SpecCard
                          label={t('vehicle.detail.vahan.fitnessStatus')}
                          value={t('vehicle.detail.vahan.fitnessValid')}
                        />
                        <SpecCard
                          label={t('vehicle.detail.vahan.hypothecation')}
                          value={t('vehicle.detail.vahan.noHypothecation')}
                        />
                      </div>
                    </div>

                    {/* Disclaimer */}
                    <div className="flex items-start gap-2 rounded-xl border border-yellow-200 bg-yellow-50 p-3">
                      <svg
                        xmlns="http://www.w3.org/2000/svg"
                        className="mt-0.5 h-4 w-4 flex-shrink-0 text-yellow-600"
                        viewBox="0 0 20 20"
                        fill="currentColor"
                      >
                        <path
                          fillRule="evenodd"
                          d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z"
                          clipRule="evenodd"
                        />
                      </svg>
                      <p className="text-xs text-yellow-800">
                        {t('vehicle.detail.vahan.disclaimer')}
                      </p>
                    </div>
                  </>
                )}
              </div>
            )}

            {activeTab === 'price' && (
              <PriceInsights vehicle={safeVehicle} similarVehicles={similarVehiclesForPricing} />
            )}
          </div>
        </div>

        {canRate && seller && (
          <div className="rounded-2xl bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm text-gray-600">Rate your experience:</p>
              <StarRating rating={0} onRate={handleRateSeller} />
            </div>
            {showSellerRatingSuccess && (
              <p className="mt-2 text-center text-sm text-green-600">Thanks for your feedback!</p>
            )}
          </div>
        )}

        {onFlagContent && (
          <div className="text-center">
            <button
              type="button"
              onClick={handleFlagClick}
              className="text-xs text-gray-500 hover:text-orange-500"
            >
              {t('vehicle.detail.reportThisListing')}
            </button>
          </div>
        )}

        {/* Recommendations */}
        {filteredRecommendations.length > 0 && (
          <div className="rounded-2xl bg-white p-4 shadow-sm">
            <h2 className="mb-4 text-xl font-bold text-gray-900">
              {t('vehicle.detail.similarVehicles')}
            </h2>
            <div className="space-y-3">
              {filteredRecommendations.map(rec => (
                <div
                  key={rec.id}
                  onClick={() => onSelectVehicle(rec)}
                  className="flex gap-4 rounded-xl bg-gray-50 p-4 transition-transform active:scale-[0.98]"
                >
                  <img
                    src={getFirstValidImage(rec.images, rec.id)}
                    alt={`${rec.make} ${rec.model}`}
                    className="h-24 w-24 rounded-lg object-cover"
                    loading="lazy"
                    decoding="async"
                    onError={e => swapToPlaceholderOnError(e.currentTarget)}
                  />
                  <div className="flex-1">
                    <h3 className="font-semibold text-gray-900">
                      {rec.year} {rec.make} {rec.model}
                    </h3>
                    <p className="mt-1 text-lg font-bold text-orange-500">
                      {formatCurrency(rec.price)}
                    </p>
                    <p className="mt-1 text-xs text-gray-600">
                      {rec.mileage.toLocaleString()} km • {rec.fuelType}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {contactToolbar}

      {/* Modals */}
      {showGallery && (
        <MobileImageGallery
          images={getValidImages(safeVehicle.images, safeVehicle.id)}
          alt={`${safeVehicle.make} ${safeVehicle.model}`}
          onClose={() => setShowGallery(false)}
        />
      )}

      {showShareSheet && (
        <MobileShareSheet
          url={window.location.href}
          title={`${safeVehicle.year} ${safeVehicle.make} ${safeVehicle.model}`}
          vehicle={vehicle}
          onClose={() => setShowShareSheet(false)}
        />
      )}

      {showEMICalculator && (
        <MobileEMICalculator
          price={safeVehicle.price}
          onClose={() => setShowEMICalculator(false)}
        />
      )}
    </div>
  );
};

const SpecCard: React.FC<{ label: string; value?: React.ReactNode }> = ({ label, value }) => {
  if (value === undefined || value === null || value === '') return null;
  return (
    <div className="rounded-lg bg-gray-50 p-4 text-center">
      <p className="mb-1 text-xs text-gray-500">{label}</p>
      <p className="text-sm font-bold text-gray-900">{value}</p>
    </div>
  );
};

export default MobileVehicleDetail;
