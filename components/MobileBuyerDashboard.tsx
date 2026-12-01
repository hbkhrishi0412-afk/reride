import React, { useState, useMemo, useEffect, useCallback, lazy, Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import type { User, Vehicle, Conversation } from '../types';
import { View as ViewEnum } from '../types';
import { getFirstValidImage, swapToPlaceholderOnError } from '../utils/imageUtils';
import * as buyerService from '../services/buyerService';
import { getLastVisibleMessageForViewer } from '../utils/conversationView';
import { getThreadLastMessagePreview } from '../utils/messagePreview';
import { StatCard, StatCardGrid, EmptyState } from './dashboard/shared';
import PendingDealsBanner from './PendingDealsBanner';
import MyDealsList from './MyDealsList';
import { useApp } from './AppProvider';
import { getComparisonCategory, isCompareDisabledForVehicle } from '../utils/compareList.js';

const ServiceCart = lazy(() => import('./ServiceCart'));
const DealDetailPage = lazy(() => import('./command-center/DealDetailPage'));

interface MobileBuyerDashboardProps {
  currentUser: User;
  vehicles: Vehicle[];
  wishlist: number[];
  conversations: Conversation[];
  onNavigate: (view: ViewEnum) => void;
  onSelectVehicle: (vehicle: Vehicle) => void;
  onToggleWishlist: (id: number) => void;
  onToggleCompare: (id: number) => void;
  comparisonList: number[];
  onViewSellerProfile: (sellerEmail: string) => void;
  onLogout?: () => void;
}

/**
 * Mobile-Optimized Buyer Dashboard
 * Features:
 * - Saved searches
 * - Price alerts
 * - Viewing history
 * - Personalized recommendations
 */
export const MobileBuyerDashboard: React.FC<MobileBuyerDashboardProps> = ({
  currentUser,
  vehicles,
  wishlist,
  conversations,
  onNavigate,
  onSelectVehicle,
  onToggleWishlist,
  onToggleCompare,
  comparisonList,
  onViewSellerProfile,
  onLogout,
}) => {
  const { t } = useTranslation();
  const { setActiveChat, addToast } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState<
    'deals' | 'overview' | 'searches' | 'activity' | 'alerts' | 'serviceTrack'
  >('deals');
  const selectedDealId = searchParams.get('deal');
  const [recentlyViewedIds, setRecentlyViewedIds] = useState<number[]>([]);
  const [savedSearches, setSavedSearches] = useState(() =>
    buyerService.getSavedSearches(currentUser?.email || '')
  );

  const setSelectedDealId = useCallback(
    (leadId: string | null) => {
      setSearchParams(current => {
        const next = new URLSearchParams(current);
        if (leadId) next.set('deal', leadId);
        else next.delete('deal');
        return next;
      });
    },
    [setSearchParams]
  );

  useEffect(() => {
    setSavedSearches(buyerService.getSavedSearches(currentUser?.email || ''));
  }, [currentUser?.email]);

  // Load recently viewed in useEffect to avoid infinite re-renders (async getRecentlyViewed)
  useEffect(() => {
    if (!currentUser?.email) return;
    const fetchRecentlyViewed = async () => {
      try {
        const ids = await buyerService.getRecentlyViewed(currentUser.email);
        setRecentlyViewedIds(ids);
      } catch (error) {
        console.error('Failed to fetch recently viewed', error);
      }
    };
    fetchRecentlyViewed();
  }, [currentUser?.email]);

  // Get recently viewed vehicles from loaded IDs
  const recentlyViewed = useMemo(() => {
    if (!vehicles || !Array.isArray(vehicles)) return [];
    const viewedIds = recentlyViewedIds.slice(0, 6);
    return vehicles.filter(v => v && viewedIds.includes(v.id));
  }, [recentlyViewedIds, vehicles]);

  const formatCurrency = (value: number) => {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(value);
  };

  const wishlistVehicles = useMemo(
    () => vehicles.filter(v => wishlist.includes(v.id)),
    [vehicles, wishlist]
  );

  const comparisonCategory = useMemo(
    () => getComparisonCategory(vehicles, comparisonList),
    [vehicles, comparisonList]
  );

  const recentConversations = useMemo(() => conversations.slice(0, 5), [conversations]);

  const priceDrops = useMemo(() => {
    if (!currentUser?.email) return [];
    return buyerService.checkPriceDrops(currentUser.email, wishlist, vehicles);
  }, [currentUser?.email, wishlist, vehicles]);

  const newMatches = useMemo(() => {
    if (!currentUser?.email) return [];
    return buyerService
      .findNewMatches(currentUser.email, vehicles)
      .filter(result => result.matches.length > 0);
  }, [currentUser?.email, vehicles]);

  const handleToggleAlerts = useCallback(
    (searchId: string, emailAlerts: boolean) => {
      buyerService.updateSavedSearch(currentUser.email, searchId, { emailAlerts });
      setSavedSearches(buyerService.getSavedSearches(currentUser.email));
    },
    [currentUser.email]
  );

  const handleDeleteSearch = useCallback(
    (searchId: string) => {
      buyerService.deleteSavedSearch(currentUser.email, searchId);
      setSavedSearches(buyerService.getSavedSearches(currentUser.email));
      addToast(t('buyerDashboard.searchDeleted', 'Saved search removed.'), 'success');
    },
    [currentUser.email, addToast, t]
  );

  const mobileTabs = useMemo(
    () => [
      {
        id: 'deals' as const,
        label: t('buyerDashboard.tab.myDeals', { defaultValue: 'My Deals' }),
      },
      { id: 'searches' as const, label: t('buyerDashboard.mobile.tab.searches') },
      { id: 'alerts' as const, label: t('buyerDashboard.tab.alerts') },
      { id: 'overview' as const, label: t('buyerDashboard.mobile.tab.overview') },
      { id: 'activity' as const, label: t('buyerDashboard.mobile.tab.activity') },
      { id: 'serviceTrack' as const, label: t('buyerDashboard.mobile.tab.trackRequests') },
    ],
    [t]
  );
  const buyerPrimaryTabIds = useMemo(() => new Set(['deals', 'searches', 'alerts']), []);
  const [showBuyerMore, setShowBuyerMore] = useState(false);
  const visibleBuyerTabs = useMemo(
    () =>
      mobileTabs.filter(
        tab => showBuyerMore || buyerPrimaryTabIds.has(tab.id) || tab.id === activeTab
      ),
    [mobileTabs, showBuyerMore, buyerPrimaryTabIds, activeTab]
  );

  if (selectedDealId) {
    return (
      <div className="min-h-full bg-gray-50 px-4 py-4">
        <Suspense fallback={<div className="h-40 animate-pulse rounded-2xl bg-gray-100" />}>
          <DealDetailPage
            leadId={selectedDealId}
            currentUser={currentUser}
            role="customer"
            conversations={conversations}
            onBack={() => setSelectedDealId(null)}
            onOpenConversation={conv => {
              setActiveChat(conv);
              onNavigate(ViewEnum.INBOX);
            }}
            onNotify={(msg, type) => addToast(msg, type ?? 'info')}
          />
        </Suspense>
      </div>
    );
  }

  return (
    <div className="min-h-full bg-gray-50">
      {/* Header */}
      <div className="border-b border-gray-200 bg-white px-4 py-4">
        <div className="flex items-start justify-between">
          <div className="flex-1">
            <h1 className="mb-1 text-2xl font-bold text-gray-900">{t('nav.dashboard')}</h1>
            <p className="text-sm text-gray-600">{t('buyerDashboard.mobile.subtitle')}</p>
          </div>
          <div className="ml-4 flex items-center gap-1">
            <button
              onClick={() => onNavigate(ViewEnum.PROFILE)}
              className="p-2 text-gray-600 transition-colors hover:text-orange-600 active:opacity-70"
              title={t('nav.myProfile')}
              aria-label={t('nav.myProfile')}
            >
              <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"
                />
              </svg>
            </button>
            {onLogout && (
              <button
                onClick={() => {
                  void Promise.resolve(onLogout());
                }}
                className="p-2 text-gray-600 transition-colors hover:text-red-600 active:opacity-70"
                title={t('nav.logout')}
                aria-label={t('nav.logout')}
              >
                <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"
                  />
                </svg>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Welcome Banner */}
      <div className="mx-4 mt-4 rounded-xl bg-gradient-to-r from-orange-500 to-orange-600 p-5 text-white">
        <div className="mb-2 flex items-start justify-between">
          <div className="flex-1">
            <h2 className="mb-1 text-xl font-bold">
              {t('buyerDashboard.mobile.welcome', {
                name: currentUser.name?.split(' ')[0] || t('buyerDashboard.mobile.guestName'),
              })}
            </h2>
            <p className="text-sm text-white/90">{t('buyerDashboard.mobile.trackJourney')}</p>
          </div>
          <div className="ml-4">
            <svg
              className="h-8 w-8 text-white/80"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253"
              />
            </svg>
          </div>
        </div>
      </div>

      <div className="mt-4 px-4">
        <PendingDealsBanner vehicles={vehicles} />
      </div>

      {/* Stats Cards — shared primitives, accessible and keyboard-navigable */}
      <div className="mt-4 px-4">
        <StatCardGrid cols={2}>
          <StatCard
            label={t('buyerDashboard.mobile.stat.saved')}
            value={wishlist.length}
            icon="❤️"
            iconGradient="from-rose-500 to-pink-600"
            accent="rose"
            dense
            onClick={() => onNavigate(ViewEnum.WISHLIST)}
          />
          <StatCard
            label={t('buyerDashboard.mobile.stat.messages')}
            value={conversations.length}
            icon="💬"
            iconGradient="from-blue-500 to-indigo-600"
            accent="blue"
            dense
            onClick={() => onNavigate(ViewEnum.INBOX)}
          />
          <StatCard
            label={t('buyerDashboard.mobile.stat.viewed')}
            value={recentlyViewed.length}
            icon="👁️"
            iconGradient="from-purple-500 to-indigo-500"
            accent="purple"
            dense
            onClick={() => setActiveTab('activity')}
          />
          <StatCard
            label={t('buyerDashboard.mobile.stat.compared')}
            value={comparisonList.length}
            icon="⚖️"
            iconGradient="from-emerald-500 to-green-600"
            accent="emerald"
            dense
            onClick={() => onNavigate(ViewEnum.COMPARISON)}
          />
        </StatCardGrid>
      </div>

      {/* Tabs — tablist with a11y semantics */}
      <div
        role="tablist"
        aria-label={t('nav.dashboard') || 'Buyer dashboard'}
        className="no-scrollbar mt-4 flex overflow-x-auto border-b border-gray-200 bg-white"
      >
        {visibleBuyerTabs.map(({ id, label }, i) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              role="tab"
              type="button"
              id={`mbd-tab-${id}`}
              aria-selected={isActive}
              aria-controls={`mbd-panel-${id}`}
              tabIndex={isActive ? 0 : -1}
              onKeyDown={e => {
                if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
                e.preventDefault();
                const next =
                  e.key === 'ArrowRight'
                    ? visibleBuyerTabs[(i + 1) % visibleBuyerTabs.length]
                    : visibleBuyerTabs[(i - 1 + visibleBuyerTabs.length) % visibleBuyerTabs.length];
                if (next) setActiveTab(next.id);
              }}
              onClick={() => setActiveTab(id)}
              className={`min-w-[20%] flex-1 py-3 text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-500 ${
                isActive
                  ? 'border-b-2 border-orange-500 text-orange-500'
                  : 'border-b-2 border-transparent text-gray-600'
              }`}
            >
              {label}
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setShowBuyerMore(open => !open)}
          className="min-w-[16%] flex-1 py-3 text-sm font-semibold text-stone-500"
        >
          {showBuyerMore ? t('common.close', { defaultValue: 'Less' }) : t('nav.more')}
        </button>
      </div>

      {/* Content */}
      <div className="px-4 py-4">
        {activeTab !== 'alerts' && (priceDrops.length > 0 || newMatches.length > 0) && (
          <button
            type="button"
            onClick={() => setActiveTab('alerts')}
            className="mb-4 flex w-full items-center justify-between gap-3 rounded-xl border border-yellow-200 bg-gradient-to-r from-yellow-50 to-amber-50 px-4 py-3 text-left active:scale-[0.99]"
            aria-label={t('buyerDashboard.newAlerts')}
          >
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-yellow-400 to-amber-500 text-white shadow">
                🔔
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-yellow-900">
                  {t('buyerDashboard.newAlerts')}
                </p>
                <p className="truncate text-xs text-yellow-800/80">
                  {priceDrops.length > 0 &&
                    t('buyerDashboard.priceDropsHeading', { count: priceDrops.length })}
                  {priceDrops.length > 0 && newMatches.length > 0 && ' • '}
                  {newMatches.length > 0 &&
                    `${newMatches.length} ${t('buyerDashboard.newMatchesHeading')}`}
                </p>
              </div>
            </div>
            <span className="shrink-0 text-sm font-semibold text-yellow-900">
              {t('buyerDashboard.viewAllArrow')}
            </span>
          </button>
        )}

        {activeTab === 'deals' && (
          <div
            role="tabpanel"
            id="mbd-panel-deals"
            aria-labelledby="mbd-tab-deals"
            className="space-y-4"
          >
            <MyDealsList
              vehicles={vehicles}
              onSelectVehicle={onSelectVehicle}
              onBrowseVehicles={() => onNavigate(ViewEnum.USED_CARS)}
              onOpenDeal={leadId => {
                setSelectedDealId(leadId);
              }}
            />
          </div>
        )}

        {activeTab === 'overview' && (
          <div
            role="tabpanel"
            id="mbd-panel-overview"
            aria-labelledby="mbd-tab-overview"
            className="space-y-6"
          >
            {/* Quick Actions Section */}
            <div className="rounded-xl bg-white p-4 shadow-sm">
              <h3 className="mb-4 text-lg font-bold text-gray-900">
                {t('buyerDashboard.mobile.quickActions')}
              </h3>
              <div className="grid grid-cols-2 gap-3">
                <button
                  onClick={() => onNavigate(ViewEnum.USED_CARS)}
                  className="rounded-xl bg-orange-50 p-4 text-center transition-transform active:scale-95"
                >
                  <svg
                    className="mx-auto mb-2 h-8 w-8 text-orange-500"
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
                  <p className="text-sm font-semibold text-gray-900">
                    {t('buyerDashboard.mobile.browseCars')}
                  </p>
                </button>
                <button
                  onClick={() => onNavigate(ViewEnum.WISHLIST)}
                  className="rounded-xl bg-red-50 p-4 text-center transition-transform active:scale-95"
                >
                  <svg
                    className="mx-auto mb-2 h-8 w-8 text-red-500"
                    fill="currentColor"
                    viewBox="0 0 20 20"
                  >
                    <path
                      fillRule="evenodd"
                      d="M3.172 5.172a4 4 0 015.656 0L10 6.343l1.172-1.171a4 4 0 115.656 5.656L10 17.657l-6.828-6.829a4 4 0 010-5.656z"
                      clipRule="evenodd"
                    />
                  </svg>
                  <p className="text-sm font-semibold text-gray-900">
                    {t('buyerDashboard.mobile.savedVehicles')}
                  </p>
                </button>
              </div>
            </div>

            {/* Saved Vehicles */}
            {wishlistVehicles.length > 0 && (
              <div>
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="text-lg font-bold text-gray-900">
                    {t('buyerDashboard.mobile.savedVehicles')}
                  </h2>
                  <button
                    onClick={() => onNavigate(ViewEnum.WISHLIST)}
                    className="text-sm font-semibold text-orange-500"
                  >
                    {t('buyerDashboard.mobile.viewAll')}
                  </button>
                </div>
                <div className="space-y-3">
                  {wishlistVehicles.slice(0, 3).map(vehicle => {
                    const isInCompare = comparisonList.includes(vehicle.id);
                    const compareDisabled = isCompareDisabledForVehicle(
                      vehicle,
                      comparisonList,
                      comparisonCategory
                    );
                    return (
                      <div
                        key={vehicle.id}
                        className="relative flex flex-col gap-3 rounded-xl bg-white p-4 shadow-sm"
                      >
                        <div className="flex gap-4">
                          <button
                            type="button"
                            onClick={() => onSelectVehicle(vehicle)}
                            aria-label={`${vehicle.year} ${vehicle.make} ${vehicle.model}, ${formatCurrency(vehicle.price)}`}
                            className="flex min-w-0 flex-1 gap-4 rounded-lg text-left transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 focus-visible:ring-offset-2 active:scale-[0.98]"
                          >
                            <img
                              src={getFirstValidImage(vehicle.images, vehicle.id)}
                              alt={`${vehicle.year} ${vehicle.make} ${vehicle.model}`}
                              className="h-20 w-20 flex-shrink-0 rounded-lg object-cover"
                              loading="lazy"
                              decoding="async"
                              onError={e => swapToPlaceholderOnError(e.currentTarget)}
                            />
                            <div className="min-w-0 flex-1">
                              <h3 className="mb-1 truncate font-semibold text-gray-900">
                                {vehicle.year} {vehicle.make} {vehicle.model}
                              </h3>
                              <p className="mb-1 text-lg font-bold text-orange-500">
                                {formatCurrency(vehicle.price)}
                              </p>
                              <p className="truncate text-xs text-gray-600">
                                {vehicle.mileage.toLocaleString()} km • {vehicle.fuelType}
                              </p>
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => onToggleWishlist(vehicle.id)}
                            aria-label={t('buyerDashboard.removeFromWishlist', 'Remove from saved')}
                            className="shrink-0 self-start p-2 text-red-500 transition-transform active:scale-95"
                          >
                            ♥
                          </button>
                        </div>
                        <button
                          type="button"
                          disabled={compareDisabled}
                          onClick={() => onToggleCompare(vehicle.id)}
                          className={`w-full rounded-lg px-4 py-2 text-sm font-semibold transition-transform active:scale-95 ${
                            isInCompare
                              ? 'bg-orange-500 text-white'
                              : compareDisabled
                                ? 'cursor-not-allowed bg-gray-100 text-gray-400'
                                : 'bg-gray-100 text-gray-700'
                          }`}
                        >
                          {isInCompare
                            ? t('compare.remove', 'Remove from Compare')
                            : t('compare.add', 'Compare')}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Recent Conversations */}
            {recentConversations.length > 0 && (
              <div>
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="text-lg font-bold text-gray-900">
                    {t('buyerDashboard.mobile.recentChats')}
                  </h2>
                  <button
                    onClick={() => onNavigate(ViewEnum.INBOX)}
                    className="text-sm font-semibold text-orange-500"
                  >
                    {t('buyerDashboard.mobile.viewAll')}
                  </button>
                </div>
                <div className="space-y-2">
                  {recentConversations.map(conv => (
                    <button
                      key={conv.id}
                      onClick={() => onNavigate(ViewEnum.INBOX)}
                      className="w-full rounded-xl bg-white p-4 text-left shadow-sm transition-transform active:scale-[0.98]"
                    >
                      <p className="mb-1 font-semibold text-gray-900">{conv.vehicleName}</p>
                      <p className="truncate text-sm text-gray-600">
                        {(() => {
                          const last = getLastVisibleMessageForViewer(conv, 'customer');
                          const { prefix, text } = getThreadLastMessagePreview(last, {
                            viewer: 'customer',
                          });
                          const line = `${prefix}${text}`;
                          return line === 'No messages yet'
                            ? t('buyerDashboard.mobile.noMessagesYet')
                            : line;
                        })()}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'searches' && (
          <div
            role="tabpanel"
            id="mbd-panel-searches"
            aria-labelledby="mbd-tab-searches"
            className="space-y-4"
          >
            {savedSearches.length === 0 ? (
              <EmptyState
                icon="🔍"
                title={t('buyerDashboard.mobile.noSavedSearches')}
                action={{
                  label: t('buyerDashboard.mobile.startSearching'),
                  onClick: () => onNavigate(ViewEnum.USED_CARS),
                }}
                dense
              />
            ) : (
              savedSearches.map((search, idx) => {
                const filters = search.filters || {};
                const filterText =
                  [
                    filters.make && t('buyerDashboard.filter.make', { value: filters.make }),
                    filters.model && t('buyerDashboard.filter.model', { value: filters.model }),
                    (filters.minPrice || filters.maxPrice) &&
                      t('buyerDashboard.filter.price', {
                        min: (filters.minPrice || 0).toLocaleString('en-IN'),
                        max: (filters.maxPrice || 0).toLocaleString('en-IN'),
                      }),
                  ]
                    .filter(Boolean)
                    .join(' • ') || t('buyerDashboard.mobile.noFilters');

                return (
                  <div
                    key={search.id ?? `search-${idx}`}
                    className="rounded-xl bg-white p-4 shadow-sm"
                  >
                    <h3 className="mb-2 truncate font-semibold text-gray-900">{search.name}</h3>
                    <p className="mb-3 text-sm text-gray-600">{filterText}</p>
                    <label className="mb-3 flex items-center gap-2 text-sm text-gray-700">
                      <input
                        type="checkbox"
                        checked={search.emailAlerts}
                        onChange={e => handleToggleAlerts(search.id, e.target.checked)}
                        className="rounded border-gray-300 text-orange-500 focus:ring-orange-500"
                      />
                      {t('buyerDashboard.emailAlerts')}
                    </label>
                    <div className="flex items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => onNavigate(ViewEnum.USED_CARS)}
                        className="rounded text-sm font-semibold text-orange-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                      >
                        {t('buyerDashboard.mobile.viewResults')}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteSearch(search.id)}
                        className="rounded text-sm font-semibold text-red-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
                      >
                        {t('buyerDashboard.deleteSearch', 'Delete')}
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {activeTab === 'activity' && (
          <div
            role="tabpanel"
            id="mbd-panel-activity"
            aria-labelledby="mbd-tab-activity"
            className="space-y-4"
          >
            {recentlyViewed.length === 0 ? (
              <EmptyState
                icon="👁️"
                title={t('buyerDashboard.mobile.noRecentlyViewed')}
                action={{
                  label: t('buyerDashboard.mobile.startBrowsing'),
                  onClick: () => onNavigate(ViewEnum.USED_CARS),
                }}
                dense
              />
            ) : (
              <div>
                <h2 className="mb-3 text-lg font-bold text-gray-900">
                  {t('buyerDashboard.recentlyViewed')}
                </h2>
                <div className="space-y-3">
                  {recentlyViewed.map(vehicle => {
                    const isInCompare = comparisonList.includes(vehicle.id);
                    const compareDisabled = isCompareDisabledForVehicle(
                      vehicle,
                      comparisonList,
                      comparisonCategory
                    );
                    return (
                      <div key={vehicle.id} className="space-y-3 rounded-xl bg-white p-4 shadow-sm">
                        <button
                          type="button"
                          onClick={() => onSelectVehicle(vehicle)}
                          aria-label={`${vehicle.year} ${vehicle.make} ${vehicle.model}, ${formatCurrency(vehicle.price)}`}
                          className="flex w-full gap-4 text-left transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 focus-visible:ring-offset-2 active:scale-[0.98]"
                        >
                          <img
                            src={getFirstValidImage(vehicle.images, vehicle.id)}
                            alt={`${vehicle.year} ${vehicle.make} ${vehicle.model}`}
                            className="h-20 w-20 flex-shrink-0 rounded-lg object-cover"
                            loading="lazy"
                            decoding="async"
                            onError={e => swapToPlaceholderOnError(e.currentTarget)}
                          />
                          <div className="min-w-0 flex-1">
                            <h3 className="mb-1 truncate font-semibold text-gray-900">
                              {vehicle.year} {vehicle.make} {vehicle.model}
                            </h3>
                            <p className="mb-1 text-lg font-bold text-orange-500">
                              {formatCurrency(vehicle.price)}
                            </p>
                            <p className="truncate text-xs text-gray-600">
                              {vehicle.mileage.toLocaleString()} km • {vehicle.fuelType}
                            </p>
                          </div>
                        </button>
                        <button
                          type="button"
                          disabled={compareDisabled}
                          onClick={() => onToggleCompare(vehicle.id)}
                          className={`w-full rounded-lg px-4 py-2 text-sm font-semibold transition-transform active:scale-95 ${
                            isInCompare
                              ? 'bg-orange-500 text-white'
                              : compareDisabled
                                ? 'cursor-not-allowed bg-gray-100 text-gray-400'
                                : 'bg-gray-100 text-gray-700'
                          }`}
                        >
                          {isInCompare
                            ? t('compare.remove', 'Remove from Compare')
                            : t('compare.add', 'Compare')}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Logout Section */}
            {onLogout && (
              <div className="mt-8 border-t border-gray-200 pt-6">
                <button
                  onClick={() => {
                    void Promise.resolve(onLogout());
                  }}
                  className="w-full rounded-xl border border-red-200 bg-red-50 py-3 font-semibold text-red-600 transition-transform active:scale-95"
                >
                  <div className="flex items-center justify-center gap-2">
                    <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"
                      />
                    </svg>
                    {t('nav.logout')}
                  </div>
                </button>
              </div>
            )}
          </div>
        )}

        {activeTab === 'alerts' && (
          <div
            role="tabpanel"
            id="mbd-panel-alerts"
            aria-labelledby="mbd-tab-alerts"
            className="space-y-4"
          >
            <h2 className="text-lg font-bold text-gray-900">{t('buyerDashboard.yourAlerts')}</h2>
            {priceDrops.length === 0 && newMatches.length === 0 ? (
              <EmptyState
                icon="🔔"
                title={t('buyerDashboard.noAlerts')}
                description={t('buyerDashboard.welcomeSubtitle', { name: currentUser.name })}
                secondaryAction={{
                  label: t('buyerDashboard.tab.savedSearches'),
                  onClick: () => setActiveTab('searches'),
                }}
                dense
              />
            ) : (
              <div className="space-y-6">
                {priceDrops.length > 0 && (
                  <div>
                    <h3 className="mb-3 font-semibold text-gray-900">
                      🔽 {t('buyerDashboard.priceDropsSection')}
                    </h3>
                    <div className="space-y-3">
                      {priceDrops.map(drop => {
                        const vehicle = vehicles.find(v => v.id === drop.vehicleId);
                        if (!vehicle) return null;
                        return (
                          <button
                            key={drop.vehicleId}
                            type="button"
                            onClick={() => onSelectVehicle(vehicle)}
                            className="flex w-full gap-4 rounded-xl bg-white p-4 text-left shadow-sm active:scale-[0.98]"
                          >
                            <img
                              src={getFirstValidImage(vehicle.images, vehicle.id)}
                              alt={`${vehicle.year} ${vehicle.make} ${vehicle.model}`}
                              className="h-20 w-24 shrink-0 rounded-lg object-cover"
                              loading="lazy"
                              decoding="async"
                              onError={e => swapToPlaceholderOnError(e.currentTarget)}
                            />
                            <div className="min-w-0 flex-1">
                              <p className="font-semibold text-gray-900">
                                {vehicle.year} {vehicle.make} {vehicle.model}
                              </p>
                              <p className="text-sm text-gray-600">
                                <span className="line-through">
                                  ₹{drop.oldPrice.toLocaleString('en-IN')}
                                </span>
                                {' → '}
                                <span className="font-bold text-orange-500">
                                  ₹{drop.newPrice.toLocaleString('en-IN')}
                                </span>
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
                {newMatches.length > 0 && (
                  <div>
                    <h3 className="mb-3 font-semibold text-gray-900">
                      ✨ {t('buyerDashboard.newMatchesHeading')}
                    </h3>
                    <div className="space-y-3">
                      {newMatches.map(result => {
                        const search = savedSearches.find(s => s.id === result.searchId);
                        if (!search) return null;
                        return (
                          <div key={result.searchId} className="rounded-xl bg-white p-4 shadow-sm">
                            <p className="font-semibold text-gray-900">{search.name}</p>
                            <p className="text-sm text-gray-600">
                              {result.matches.length === 1
                                ? t('buyerDashboard.oneNewMatch')
                                : t('buyerDashboard.nNewMatches', { count: result.matches.length })}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {activeTab === 'serviceTrack' && (
          <div
            role="tabpanel"
            id="mbd-panel-serviceTrack"
            aria-labelledby="mbd-tab-serviceTrack"
            className="space-y-4"
          >
            <div className="rounded-xl border border-gray-100 bg-white p-4 shadow-sm">
              <h2 className="mb-1 text-lg font-bold text-gray-900">
                {t('buyerDashboard.trackRequests.title')}
              </h2>
              <p className="mb-4 text-sm text-gray-600">
                {t('buyerDashboard.trackRequests.subtitle')}
              </p>
              <button
                type="button"
                onClick={() => onNavigate(ViewEnum.SERVICE_CART)}
                className="mb-4 w-full rounded-xl bg-orange-500 py-3 font-semibold text-white transition-transform active:scale-95"
              >
                {t('buyerDashboard.trackRequests.bookService')}
              </button>
              <Suspense
                fallback={
                  <div className="py-6 text-center text-sm text-gray-600">
                    {t('buyerDashboard.trackRequests.loading')}
                  </div>
                }
              >
                <ServiceCart isLoggedIn embedTrackOnly customerUserId={currentUser?.id ?? null} />
              </Suspense>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default MobileBuyerDashboard;
