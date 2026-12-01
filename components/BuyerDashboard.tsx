import React, { useState, useMemo, useCallback, useEffect, lazy, Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import type { User, Vehicle, SavedSearch, Conversation } from '../types';
import { View } from '../types';
import * as buyerService from '../services/buyerService';
import VehicleCard from './VehicleCard';
import LazyImage from './LazyImage';
import { getFirstValidImage } from '../utils/imageUtils';
import { StatCard, StatCardGrid, EmptyState } from './dashboard/shared';
import PendingDealsBanner from './PendingDealsBanner';
import MyDealsList from './MyDealsList';
import { useApp } from './AppProvider';
import { isCompareDisabledForVehicle } from '../utils/compareList.js';

const ServiceCart = lazy(() => import('./ServiceCart'));
const DealDetailPage = lazy(() => import('./command-center/DealDetailPage'));

interface BuyerDashboardProps {
  currentUser: User;
  vehicles: Vehicle[];
  wishlist: number[];
  conversations: Conversation[];
  onNavigate: (view: View) => void;
  onSelectVehicle: (vehicle: Vehicle) => void;
  onToggleWishlist: (id: number) => void;
  onToggleCompare: (id: number) => void;
  comparisonList: number[];
  onViewSellerProfile: (sellerEmail: string) => void;
}

const BuyerDashboard: React.FC<BuyerDashboardProps> = ({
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
}) => {
  const { t } = useTranslation();
  const { comparisonCategory, setActiveChat, addToast } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState<
    'deals' | 'overview' | 'searches' | 'alerts' | 'serviceTrack'
  >('deals');
  const selectedDealId = searchParams.get('deal');
  // Removed unused showSaveSearchModal state
  const [savedSearches, setSavedSearches] = useState<SavedSearch[]>(() =>
    buyerService.getSavedSearches(currentUser?.email || '')
  );
  const [recentlyViewedIds, setRecentlyViewedIds] = useState<number[]>([]);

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

  // Load recently viewed once per user so the stat card count stays accurate across tabs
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

  const publishedVehicles = useMemo(
    () => (vehicles || []).filter(v => v && v.status === 'published'),
    [vehicles]
  );

  // Get recently viewed vehicles from loaded IDs
  const recentlyViewed = useMemo(() => {
    if (!publishedVehicles.length) return [];
    const viewedIds = recentlyViewedIds.slice(0, 6);
    return publishedVehicles.filter(v => v && viewedIds.includes(v.id));
  }, [recentlyViewedIds, publishedVehicles]);

  // Get wishlist vehicles
  const wishlistVehicles = useMemo(() => {
    if (!publishedVehicles.length) return [];
    return publishedVehicles.filter(v => v && wishlist.includes(v.id)).slice(0, 6);
  }, [publishedVehicles, wishlist]);

  // Check for price drops — only when alerts tab or banner is relevant
  const priceDrops = useMemo(() => {
    if (!currentUser?.email) return [];
    if (activeTab !== 'alerts' && activeTab !== 'overview') return [];
    return buyerService.checkPriceDrops(currentUser.email, wishlist, publishedVehicles);
  }, [currentUser?.email, wishlist, publishedVehicles, activeTab]);

  // Find new matches for saved searches
  const newMatches = useMemo(() => {
    if (!currentUser?.email) return [];
    if (activeTab !== 'alerts' && activeTab !== 'overview' && activeTab !== 'searches') return [];
    return buyerService
      .findNewMatches(currentUser.email, publishedVehicles)
      .filter(result => result.matches.length > 0);
  }, [currentUser?.email, publishedVehicles, activeTab]);

  const handleDeleteSearch = useCallback(
    (searchId: string) => {
      buyerService.deleteSavedSearch(currentUser.email, searchId);
      setSavedSearches(buyerService.getSavedSearches(currentUser.email));
    },
    [currentUser.email]
  );

  const handleToggleAlerts = useCallback(
    (searchId: string, emailAlerts: boolean) => {
      buyerService.updateSavedSearch(currentUser.email, searchId, { emailAlerts });
      setSavedSearches(buyerService.getSavedSearches(currentUser.email));
    },
    [currentUser.email]
  );

  // Safety check: show login prompt when no currentUser (after all hooks)
  if (!currentUser) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <div className="text-center">
          <h2 className="mb-4 text-2xl font-bold text-reride-text-dark">
            {t('buyerDashboard.loginPrompt')}
          </h2>
          <button
            onClick={() => onNavigate(View.LOGIN_PORTAL)}
            className="btn-brand-primary rounded-lg px-6 py-2 text-white"
          >
            {t('buyerDashboard.goToLogin')}
          </button>
        </div>
      </div>
    );
  }

  if (selectedDealId) {
    return (
      <div className="min-h-screen bg-gray-50 px-4 py-6">
        <Suspense fallback={<div className="h-40 animate-pulse rounded-2xl bg-gray-100" />}>
          <DealDetailPage
            leadId={selectedDealId}
            currentUser={currentUser}
            role="customer"
            conversations={conversations}
            onBack={() => setSelectedDealId(null)}
            onOpenConversation={conv => {
              setActiveChat(conv);
              onNavigate(View.INBOX);
            }}
            onNotify={(msg, type) => addToast(msg, type ?? 'info')}
          />
        </Suspense>
      </div>
    );
  }

  return (
    <div className="relative min-h-screen overflow-hidden bg-gradient-to-br from-slate-50 via-white to-blue-50">
      {/* Background Elements */}
      <div className="absolute inset-0 overflow-hidden">
        <div className="absolute right-20 top-20 h-80 w-80 animate-pulse rounded-full bg-gradient-to-br from-blue-200/20 to-purple-200/20 blur-3xl"></div>
        <div
          className="absolute bottom-20 left-20 h-96 w-96 animate-pulse rounded-full bg-gradient-to-tr from-orange-200/15 to-pink-200/15 blur-3xl"
          style={{ animationDelay: '2s' }}
        ></div>
      </div>

      <div className="relative z-10 mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[240px_1fr] lg:gap-8">
          {/* Premium Sidebar */}
          <aside className="lg:col-span-1">
            <nav
              aria-label={t('buyerDashboard.myDashboard') || 'Buyer dashboard'}
              className="rounded-3xl border border-white/20 bg-white/80 p-4 shadow-xl backdrop-blur-xl sm:p-5 lg:sticky lg:top-6"
            >
              <div className="mb-4 flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500 to-purple-600">
                  <svg
                    className="h-6 w-6 text-white"
                    fill="currentColor"
                    viewBox="0 0 20 20"
                    aria-hidden="true"
                  >
                    <path d="M3 4a1 1 0 011-1h12a1 1 0 110 2H4a1 1 0 01-1-1zm0 4a1 1 0 011-1h12a1 1 0 110 2H4a1 1 0 01-1-1zm0 4a1 1 0 011-1h12a1 1 0 110 2H4a1 1 0 01-1-1zm0 4a1 1 0 011-1h12a1 1 0 110 2H4a1 1 0 01-1-1z" />
                  </svg>
                </div>
                <h3 className="bg-gradient-to-r from-gray-900 via-blue-800 to-purple-800 bg-clip-text text-lg font-bold text-transparent">
                  {t('nav.dashboard')}
                </h3>
              </div>

              <div role="tablist" aria-orientation="vertical" className="space-y-2">
                {[
                  {
                    id: 'deals' as const,
                    label: t('buyerDashboard.tab.myDeals', { defaultValue: 'My Deals' }),
                    icon: (
                      <svg
                        className="h-5 w-5"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                        aria-hidden="true"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4"
                        />
                      </svg>
                    ),
                  },
                  {
                    id: 'overview' as const,
                    label: t('buyerDashboard.tab.overview'),
                    icon: (
                      <svg
                        className="h-5 w-5"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                        aria-hidden="true"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"
                        />
                      </svg>
                    ),
                  },
                  {
                    id: 'searches' as const,
                    label: t('buyerDashboard.tab.savedSearches'),
                    icon: (
                      <svg
                        className="h-5 w-5"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                        aria-hidden="true"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                        />
                      </svg>
                    ),
                  },
                  {
                    id: 'alerts' as const,
                    label: t('buyerDashboard.tab.alerts'),
                    icon: (
                      <svg
                        className="h-5 w-5"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                        aria-hidden="true"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M15 17h5l-5 5v-5zM4.828 7l2.586 2.586a2 2 0 002.828 0L12.828 7H4.828z"
                        />
                      </svg>
                    ),
                    badge: priceDrops.length + newMatches.length,
                  },
                  {
                    id: 'serviceTrack' as const,
                    label: t('buyerDashboard.tab.trackRequests'),
                    icon: (
                      <svg
                        className="h-5 w-5"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                        aria-hidden="true"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01"
                        />
                      </svg>
                    ),
                  },
                ].map(tab => {
                  const isActive = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      role="tab"
                      type="button"
                      id={`buyer-tab-${tab.id}`}
                      aria-selected={isActive}
                      aria-controls={`buyer-panel-${tab.id}`}
                      tabIndex={isActive ? 0 : -1}
                      onClick={() => setActiveTab(tab.id)}
                      className={`group flex w-full items-center gap-3 rounded-xl px-4 py-3 text-left transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 ${
                        isActive
                          ? 'bg-gradient-to-r from-blue-500 to-purple-600 text-white shadow-lg'
                          : 'text-gray-600 hover:bg-gradient-to-r hover:from-blue-50 hover:to-purple-50 hover:text-blue-600'
                      }`}
                    >
                      {tab.icon}
                      <span className="flex-1 truncate font-medium">{tab.label}</span>
                      {tab.badge !== undefined && tab.badge > 0 && (
                        <span
                          aria-label={`${tab.badge} items`}
                          className={`rounded-full px-2 py-0.5 text-xs font-bold ${
                            isActive
                              ? 'bg-white/20 text-white'
                              : 'bg-gradient-to-r from-red-500 to-pink-500 text-white'
                          }`}
                        >
                          {tab.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </nav>
          </aside>

          {/* Main Content */}
          <main className="lg:col-span-1">
            {/* Header */}
            <div className="mb-8">
              <h1 className="mb-2 text-3xl font-bold text-gray-900">
                {t('buyerDashboard.myDashboard')}
              </h1>
              <p className="text-gray-600">
                {t('buyerDashboard.welcomeSubtitle', { name: currentUser.name })}
              </p>
            </div>

            {activeTab === 'deals' && <PendingDealsBanner vehicles={publishedVehicles} />}

            {/* Stats Cards — shared primitives for consistency across roles */}
            <StatCardGrid cols={4} className="mb-6">
              <StatCard
                label={t('buyerDashboard.stat.wishlist')}
                value={wishlist.length}
                icon="❤️"
                onClick={() => onNavigate(View.WISHLIST)}
                iconGradient="from-rose-500 to-pink-600"
                accent="rose"
              />
              <StatCard
                label={t('buyerDashboard.stat.messages')}
                value={conversations.length}
                icon="💬"
                onClick={() => onNavigate(View.INBOX)}
                iconGradient="from-blue-500 to-indigo-600"
                accent="blue"
              />
              <StatCard
                label={t('buyerDashboard.stat.savedSearches')}
                value={savedSearches.length}
                icon="🔍"
                onClick={() => setActiveTab('searches')}
                iconGradient="from-orange-500 to-amber-500"
                accent="orange"
              />
              <StatCard
                label={t('buyerDashboard.stat.recentlyViewed')}
                value={recentlyViewed.length}
                icon="👁️"
                onClick={() => setActiveTab('overview')}
                iconGradient="from-purple-500 to-indigo-500"
                accent="purple"
              />
            </StatCardGrid>

            {/* Compact alerts banner — summary only; full details live in the Alerts tab */}
            {activeTab !== 'alerts' && (priceDrops.length > 0 || newMatches.length > 0) && (
              <button
                type="button"
                onClick={() => setActiveTab('alerts')}
                className="group mb-6 flex w-full items-center justify-between gap-4 rounded-2xl border border-yellow-200 bg-gradient-to-r from-yellow-50 to-amber-50 px-5 py-4 transition-all hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-yellow-500 focus-visible:ring-offset-2"
                aria-label={t('buyerDashboard.newAlerts')}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    aria-hidden="true"
                    className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-yellow-400 to-amber-500 text-white shadow"
                  >
                    🔔
                  </span>
                  <div className="min-w-0 text-left">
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
                <span className="whitespace-nowrap text-sm font-semibold text-yellow-900 transition-transform group-hover:translate-x-0.5">
                  {t('buyerDashboard.viewAllArrow')}
                </span>
              </button>
            )}

            {/* Content */}
            <div className="mb-8 rounded-2xl border border-gray-100 bg-white shadow-soft">
              <div className="p-4 sm:p-6">
                {activeTab === 'deals' && (
                  <div
                    role="tabpanel"
                    id="buyer-panel-deals"
                    aria-labelledby="buyer-tab-deals"
                    className="space-y-4"
                  >
                    <div>
                      <h3 className="mb-1 text-xl font-bold text-gray-900">
                        {t('buyerDashboard.deals.title', { defaultValue: 'My Deals' })}
                      </h3>
                      <p className="mb-4 text-sm text-gray-600">
                        {t('buyerDashboard.deals.subtitle', {
                          defaultValue: 'Track every vehicle deal from chat to RC transfer.',
                        })}
                      </p>
                      <MyDealsList
                        vehicles={publishedVehicles}
                        onSelectVehicle={onSelectVehicle}
                        onBrowseVehicles={() => onNavigate(View.USED_CARS)}
                        onOpenDeal={leadId => {
                          setSelectedDealId(leadId);
                        }}
                      />
                    </div>
                  </div>
                )}
                {/* Overview Tab */}
                {activeTab === 'overview' && (
                  <div
                    role="tabpanel"
                    id="buyer-panel-overview"
                    aria-labelledby="buyer-tab-overview"
                    className="space-y-8"
                  >
                    {/* Wishlist Section */}
                    {wishlistVehicles.length > 0 && (
                      <div>
                        <div className="mb-4 flex items-center justify-between">
                          <h3 className="text-xl font-bold text-gray-900">
                            ❤️ {t('buyerDashboard.yourWishlist')}
                          </h3>
                          <button
                            onClick={() => onNavigate(View.WISHLIST)}
                            className="text-sm font-semibold text-reride-orange hover:underline"
                          >
                            {t('buyerDashboard.viewAllArrow')}
                          </button>
                        </div>
                        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
                          {wishlistVehicles.map(vehicle => (
                            <VehicleCard
                              key={vehicle.id}
                              vehicle={vehicle}
                              onSelect={onSelectVehicle}
                              onToggleCompare={onToggleCompare}
                              isSelectedForCompare={comparisonList.includes(vehicle.id)}
                              onToggleWishlist={onToggleWishlist}
                              isInWishlist={wishlist.includes(vehicle.id)}
                              isCompareDisabled={isCompareDisabledForVehicle(
                                vehicle,
                                comparisonList,
                                comparisonCategory
                              )}
                              onViewSellerProfile={onViewSellerProfile}
                            />
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Recently Viewed Section */}
                    {recentlyViewed.length > 0 && (
                      <div>
                        <h3 className="mb-4 text-xl font-bold text-gray-900">
                          👁️ {t('buyerDashboard.recentlyViewed')}
                        </h3>
                        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
                          {recentlyViewed.map(vehicle => (
                            <VehicleCard
                              key={vehicle.id}
                              vehicle={vehicle}
                              onSelect={onSelectVehicle}
                              onToggleCompare={onToggleCompare}
                              isSelectedForCompare={comparisonList.includes(vehicle.id)}
                              onToggleWishlist={onToggleWishlist}
                              isInWishlist={wishlist.includes(vehicle.id)}
                              isCompareDisabled={isCompareDisabledForVehicle(
                                vehicle,
                                comparisonList,
                                comparisonCategory
                              )}
                              onViewSellerProfile={onViewSellerProfile}
                            />
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Empty-state when both wishlist and recently viewed are empty */}
                    {wishlistVehicles.length === 0 && recentlyViewed.length === 0 && (
                      <EmptyState
                        icon="🛍️"
                        title={t('buyerDashboard.noRecentActivity')}
                        description={t('buyerDashboard.welcomeSubtitle', {
                          name: currentUser.name,
                        })}
                        action={{
                          label: t('buyerDashboard.browseVehicles'),
                          onClick: () => onNavigate(View.USED_CARS),
                        }}
                        secondaryAction={
                          savedSearches.length > 0
                            ? {
                                label: t('buyerDashboard.tab.savedSearches'),
                                onClick: () => setActiveTab('searches'),
                              }
                            : undefined
                        }
                      />
                    )}
                  </div>
                )}

                {/* Saved Searches Tab */}
                {activeTab === 'searches' && (
                  <div
                    role="tabpanel"
                    id="buyer-panel-searches"
                    aria-labelledby="buyer-tab-searches"
                  >
                    <div className="mb-6 flex items-center justify-between">
                      <h3 className="text-xl font-bold text-gray-900">
                        {t('buyerDashboard.yourSavedSearches')}
                      </h3>
                    </div>

                    {savedSearches.length === 0 ? (
                      <EmptyState
                        icon="🔍"
                        title={t('buyerDashboard.noSavedSearches')}
                        action={{
                          label: t('buyerDashboard.browseVehicles'),
                          onClick: () => onNavigate(View.USED_CARS),
                        }}
                      />
                    ) : (
                      <div className="space-y-4">
                        {savedSearches.map(search => {
                          const matches = buyerService.matchVehiclesToSearch(
                            publishedVehicles,
                            search
                          );
                          return (
                            <div
                              key={search.id}
                              className="rounded-lg border border-gray-100 bg-gray-50 p-4"
                            >
                              <div className="mb-2 flex items-start justify-between">
                                <div>
                                  <h4 className="font-semibold text-gray-900">{search.name}</h4>
                                  <p className="text-sm text-gray-600">
                                    {matches.length === 1
                                      ? t('buyerDashboard.oneMatchFound')
                                      : t('buyerDashboard.nMatchesFound', {
                                          count: matches.length,
                                        })}
                                  </p>
                                </div>
                                <button
                                  onClick={() => handleDeleteSearch(search.id)}
                                  className="text-red-500 hover:text-red-700"
                                >
                                  <svg
                                    className="h-5 w-5"
                                    fill="none"
                                    viewBox="0 0 24 24"
                                    stroke="currentColor"
                                  >
                                    <path
                                      strokeLinecap="round"
                                      strokeLinejoin="round"
                                      strokeWidth={2}
                                      d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                                    />
                                  </svg>
                                </button>
                              </div>

                              {/* Search Filters Display */}
                              <div className="mb-3 flex flex-wrap gap-2">
                                {search.filters.make && (
                                  <span className="rounded border border-gray-100 bg-white px-2 py-1 text-xs text-gray-700">
                                    {t('buyerDashboard.filter.make', {
                                      value: search.filters.make,
                                    })}
                                  </span>
                                )}
                                {search.filters.model && (
                                  <span className="rounded border border-gray-100 bg-white px-2 py-1 text-xs text-gray-700">
                                    {t('buyerDashboard.filter.model', {
                                      value: search.filters.model,
                                    })}
                                  </span>
                                )}
                                {(search.filters.minPrice || search.filters.maxPrice) && (
                                  <span className="rounded border border-gray-100 bg-white px-2 py-1 text-xs text-gray-700">
                                    {t('buyerDashboard.filter.price', {
                                      min: (search.filters.minPrice || 0).toLocaleString('en-IN'),
                                      max: (search.filters.maxPrice || 0).toLocaleString('en-IN'),
                                    })}
                                  </span>
                                )}
                                {search.filters.transmission && (
                                  <span className="rounded border border-gray-100 bg-white px-2 py-1 text-xs text-gray-700">
                                    {t('buyerDashboard.filter.transmission', {
                                      value: search.filters.transmission,
                                    })}
                                  </span>
                                )}
                                {search.filters.ownership && (
                                  <span className="rounded border border-gray-100 bg-white px-2 py-1 text-xs text-gray-700">
                                    {t('buyerDashboard.filter.ownership', {
                                      value:
                                        search.filters.ownership === '1'
                                          ? t('listings.mobileFilter.owner1')
                                          : search.filters.ownership === '2'
                                            ? t('listings.mobileFilter.owner2')
                                            : t('listings.mobileFilter.owner3plus'),
                                    })}
                                  </span>
                                )}
                              </div>

                              {/* Email Alerts Toggle */}
                              <label className="flex cursor-pointer items-center gap-2">
                                <input
                                  type="checkbox"
                                  checked={search.emailAlerts}
                                  onChange={e => handleToggleAlerts(search.id, e.target.checked)}
                                  className="rounded"
                                />
                                <span className="text-sm text-gray-700">
                                  {t('buyerDashboard.emailAlerts')}
                                </span>
                              </label>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* Alerts Tab */}
                {activeTab === 'alerts' && (
                  <div role="tabpanel" id="buyer-panel-alerts" aria-labelledby="buyer-tab-alerts">
                    <h3 className="mb-6 text-xl font-bold text-gray-900">
                      {t('buyerDashboard.yourAlerts')}
                    </h3>
                    {priceDrops.length === 0 && newMatches.length === 0 ? (
                      <EmptyState
                        icon="🔔"
                        title={t('buyerDashboard.noAlerts')}
                        description={t('buyerDashboard.welcomeSubtitle', {
                          name: currentUser.name,
                        })}
                        secondaryAction={{
                          label: t('buyerDashboard.tab.savedSearches'),
                          onClick: () => setActiveTab('searches'),
                        }}
                      />
                    ) : (
                      <div className="space-y-6">
                        {priceDrops.length > 0 && (
                          <div>
                            <h4 className="mb-4 font-semibold text-gray-900">
                              🔽 {t('buyerDashboard.priceDropsSection')}
                            </h4>
                            <div className="space-y-3">
                              {priceDrops.map(drop => {
                                const vehicle = publishedVehicles.find(
                                  v => v.id === drop.vehicleId
                                );
                                if (!vehicle) return null;
                                return (
                                  <button
                                    key={drop.vehicleId}
                                    type="button"
                                    className="w-full cursor-pointer rounded-lg border border-gray-100 bg-white p-4 text-left transition-shadow hover:shadow-md"
                                    onClick={() => onSelectVehicle(vehicle)}
                                  >
                                    <div className="flex items-center gap-4">
                                      <LazyImage
                                        src={getFirstValidImage(vehicle.images, vehicle.id)}
                                        alt={`${vehicle.make} ${vehicle.model}`}
                                        className="h-20 w-24 rounded-lg object-cover"
                                        width={200}
                                        quality={80}
                                      />
                                      <div className="flex-1">
                                        <p className="font-semibold text-gray-900">
                                          {vehicle.year} {vehicle.make} {vehicle.model}
                                        </p>
                                        <p className="text-sm text-gray-600">
                                          <span className="line-through">
                                            ₹{drop.oldPrice.toLocaleString('en-IN')}
                                          </span>
                                          {' → '}
                                          <span className="font-bold text-reride-orange">
                                            ₹{drop.newPrice.toLocaleString('en-IN')}
                                          </span>
                                        </p>
                                      </div>
                                    </div>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}
                        {newMatches.length > 0 && (
                          <div className={priceDrops.length > 0 ? 'mt-6' : ''}>
                            <h4 className="mb-4 font-semibold text-gray-900">
                              ✨ {t('buyerDashboard.newMatchesHeading')}
                            </h4>
                            <div className="space-y-3">
                              {newMatches.map(result => {
                                const search = savedSearches.find(s => s.id === result.searchId);
                                if (!search) return null;
                                return (
                                  <div
                                    key={result.searchId}
                                    className="rounded-lg border border-gray-100 bg-white p-4"
                                  >
                                    <p className="mb-1 font-semibold text-gray-900">
                                      {search.name}
                                    </p>
                                    <p className="text-sm text-gray-600">
                                      {result.matches.length === 1
                                        ? t('buyerDashboard.oneNewMatch')
                                        : t('buyerDashboard.nNewMatches', {
                                            count: result.matches.length,
                                          })}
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
                    id="buyer-panel-serviceTrack"
                    aria-labelledby="buyer-tab-serviceTrack"
                  >
                    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <h3 className="text-xl font-bold text-gray-900">
                          {t('buyerDashboard.trackRequests.title')}
                        </h3>
                        <p className="mt-1 text-sm text-gray-600">
                          {t('buyerDashboard.trackRequests.subtitle')}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onNavigate(View.SERVICE_CART)}
                        className="btn-brand-primary whitespace-nowrap rounded-lg px-4 py-2 text-sm font-semibold text-white"
                      >
                        {t('buyerDashboard.trackRequests.bookService')}
                      </button>
                    </div>
                    <Suspense
                      fallback={
                        <div className="py-8 text-center text-sm text-gray-600">
                          {t('buyerDashboard.trackRequests.loading')}
                        </div>
                      }
                    >
                      <ServiceCart
                        isLoggedIn
                        embedTrackOnly
                        customerUserId={currentUser?.id ?? null}
                      />
                    </Suspense>
                  </div>
                )}
              </div>
            </div>
          </main>
        </div>
      </div>
    </div>
  );
};

export default BuyerDashboard;
