import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { View as ViewEnum, VehicleCategory, type Vehicle } from '../types';
import { getFirstValidImage, optimizeImageUrl } from '../utils/imageUtils';
import { matchesLocation } from '../utils/cityMapping';
import { countCityVehicles } from '../utils/storefrontDiscoveryCounts';
import MobileVehicleCard from './MobileVehicleCard';
import { useApp } from './AppProvider';
import { isCompareDisabledForVehicle } from '../utils/compareList.js';
import LazyImage from './LazyImage';

import { useStorefrontAggregates } from '../hooks/useStorefrontAggregates';
import { isPublicBuyListing } from '../services/listingLifecycleService';
import { showVerifiedListingBadge } from '../utils/listingTrust';
import {
  getHomeDesktopCityStyle,
  HOME_DISCOVERY_CATEGORIES,
  HOME_DISCOVERY_CITY_ORDER,
  HOME_HERO_SURFACE,
  HOME_SECTION_BG,
  HOME_SECTION_FADE,
  HOME_LISTING_CARD,
} from '../constants/homeDiscovery';
import DealRoomHeroPreview from './DealRoomHeroPreview';
import { HomeCategoryTiles } from './home/HomeCategoryTiles';
import { HomeCityGrid } from './home/HomeCityGrid';
import { HomeParkingSection } from './home/HomeParkingSection';
import { HomeServicesHero } from './home/HomeServicesHero';
import { RECENTLY_VIEWED_CHANGED_EVENT, getLocalRecentIds } from '../utils/recentlyViewed';
import { getPopularMakes } from '../utils/popularListings';
import { PopularCitiesChips } from './PopularCitiesChips';
import { useRevealOnScroll } from '../hooks/useRevealOnScroll';
import ActiveDealsHomeBanner from './ActiveDealsHomeBanner';
import type { User } from '../types';

// Rough EMI estimate: 5-year loan at ~10% APR, 20% down. Display-only.
const estimateMobileEmi = (price: number) => {
  const principal = price * 0.8;
  const monthlyRate = 0.1 / 12;
  const months = 60;
  const emi =
    (principal * monthlyRate * Math.pow(1 + monthlyRate, months)) /
    (Math.pow(1 + monthlyRate, months) - 1);
  return Math.round(emi / 100) * 100;
};

interface MobileHomePageProps {
  onSearch: (query: string) => void;
  /**
   * Deep-link filter applier. Budget and brand chips push structured filters
   * into the URL query string; VehicleList applies them on mount.
   */
  onApplyFilters?: (opts: { filters?: Record<string, string | number>; query?: string }) => void;
  onSelectCategory: (category: VehicleCategory) => void;
  featuredVehicles: Vehicle[];
  onSelectVehicle: (vehicle: Vehicle) => void;
  onToggleCompare: (id: number) => void;
  comparisonList: number[];
  onToggleWishlist: (id: number) => void;
  wishlist: number[];
  onViewSellerProfile: (sellerEmail: string) => void;
  recommendations: Vehicle[];
  allVehicles: Vehicle[];
  onNavigate: (view: ViewEnum) => void;
  onSelectCity: (city: string) => void;
  /**
   * Current user's saved/detected location. Passed through for catalog filtering;
   * the location picker lives in the mobile brand header bar.
   */
  userLocation?: string;
  onLocationChange?: (location: string) => void;
  addToast?: (message: string, type: 'success' | 'error' | 'info') => void;
  selectedCity?: string;
  onBrowseAllIndia?: () => void;
  onUseMyLocation?: (city: string, locationLabel: string) => void;
  /** True while the vehicle catalog has not finished its first load. */
  isCatalogLoading?: boolean;
  /** Retry catalog fetch after a network/API failure. */
  onRetryCatalogLoad?: () => void;
  currentUser?: User | null;
}

/**
 * Mobile-Optimized Home Page
 * Features:
 * - Hero with search + budget/brand chips
 * - Swipeable featured vehicles carousel
 * - Touch-friendly category/city selection
 */
export const MobileHomePage: React.FC<MobileHomePageProps> = React.memo(
  ({
    onSearch,
    onApplyFilters,
    onSelectCategory,
    featuredVehicles,
    onSelectVehicle,
    onToggleCompare,
    onToggleWishlist,
    wishlist,
    comparisonList,
    onViewSellerProfile: _onViewSellerProfile,
    recommendations,
    allVehicles,
    onNavigate,
    onSelectCity,
    userLocation: _userLocation,
    onLocationChange: _onLocationChange,
    addToast,
    selectedCity = '',
    onBrowseAllIndia,
    onUseMyLocation: _onUseMyLocation,
    isCatalogLoading = false,
    onRetryCatalogLoad,
    currentUser = null,
  }) => {
    const { t } = useTranslation();
    const { comparisonCategory } = useApp();

    // Fallback toast when the parent didn't pass one (keeps LocationModal happy
    // without forcing every caller to wire a toast bus).
    const noopToast = useCallback((_message: string, _type: 'success' | 'error' | 'info') => {
      // Intentionally empty; the parent should provide a real toast impl.
    }, []);
    const { data: storefrontAgg } = useStorefrontAggregates();
    const [searchQuery, setSearchQuery] = useState('');
    const carouselRef = useRef<HTMLDivElement>(null);
    const [carouselIndex, setCarouselIndex] = useState(0);

    // Voice search (Web Speech API) — feature-detected so we can hide the mic
    // button on unsupported browsers (Firefox desktop, older iOS WebViews).
    const [isListening, setIsListening] = useState(false);
    const recognitionRef = useRef<{ stop: () => void } | null>(null);
    const supportsVoiceSearch = useMemo(() => {
      if (typeof window === 'undefined') return false;
      return 'SpeechRecognition' in window || 'webkitSpeechRecognition' in window;
    }, []);

    // Reveal-on-scroll refs for major mobile sections (fade-up entrance).

    // Recently-viewed ids — populated by AppProvider.selectVehicle via
    // `utils/recentlyViewed` (localStorage). We subscribe to the in-app
    // "changed" event so the strip updates after the user taps a card,
    // navigates to detail, and returns home.
    const [recentIds, setRecentIds] = useState<number[]>(() => getLocalRecentIds());
    useEffect(() => {
      if (typeof window === 'undefined') return;
      const refresh = () => setRecentIds(getLocalRecentIds());
      refresh();
      window.addEventListener(RECENTLY_VIEWED_CHANGED_EVENT, refresh);
      // Cross-tab sync.
      const onStorage = (e: StorageEvent) => {
        if (e.key === 'reride.recentlyViewed.local') refresh();
      };
      window.addEventListener('storage', onStorage);
      return () => {
        window.removeEventListener(RECENTLY_VIEWED_CHANGED_EVENT, refresh);
        window.removeEventListener('storage', onStorage);
      };
    }, []);

    const continueBrowsingVehicles = useMemo(() => {
      if (!recentIds.length) return [];
      const idToVehicle = new Map<number, Vehicle>();
      allVehicles.forEach(v => {
        if (v?.id != null) idToVehicle.set(v.id, v);
      });
      return recentIds
        .map(id => idToVehicle.get(id))
        .filter((v): v is Vehicle => !!v && v.status !== 'sold')
        .slice(0, 8);
    }, [recentIds, allVehicles]);

    const continueRef = useRevealOnScroll<HTMLDivElement>(0);

    const featuredRef = useRevealOnScroll<HTMLDivElement>(0);
    const categoriesRef = useRevealOnScroll<HTMLDivElement>(0);
    const citiesRef = useRevealOnScroll<HTMLDivElement>(0);
    const recsRef = useRevealOnScroll<HTMLDivElement>(0);
    const sellRef = useRevealOnScroll<HTMLDivElement>(0);
    const trendingRef = useRevealOnScroll<HTMLDivElement>(0);
    const serviceRef = useRevealOnScroll<HTMLDivElement>(0);
    /**
     * Featured carousel: horizontal scroll + strict touch heuristics used to swallow taps on real devices
     * (small scrollDelta / missing synthetic click on iOS). Pointer down→up with a movement slop fixes opens.
     */
    const carouselPointerRef = useRef<{
      pointerId: number;
      x: number;
      y: number;
      vehicleId: number;
    } | null>(null);
    /** After pointer-up navigation, skip the follow-up synthetic click (selectVehicle dedupes, but avoids double work). */
    const carouselTapSuppressClickRef = useRef(false);
    /** Touch fallback when Pointer Events + click are unreliable inside horizontal scroll (Android WebView). */
    const carouselTouchRef = useRef<{
      x: number;
      y: number;
      vehicleId: number;
    } | null>(null);

    const activeLocationFilter = useMemo(() => {
      const raw = selectedCity.trim();
      if (!raw || /^all of india$/i.test(raw)) return '';
      return raw;
    }, [selectedCity]);

    const publishedVehicles = useMemo(() => {
      const base = allVehicles.filter(
        vehicle => vehicle && isPublicBuyListing(vehicle) && vehicle.listingType !== 'rental'
      );
      if (!activeLocationFilter) return base;
      return base.filter(vehicle =>
        matchesLocation(vehicle.city, vehicle.state, activeLocationFilter)
      );
    }, [allVehicles, activeLocationFilter]);

    const localizedRecommendations = useMemo(() => {
      if (!activeLocationFilter) return recommendations;
      return recommendations.filter(vehicle =>
        matchesLocation(vehicle.city, vehicle.state, activeLocationFilter)
      );
    }, [recommendations, activeLocationFilter]);

    const cities = useMemo(
      () =>
        HOME_DISCOVERY_CITY_ORDER.map(name => {
          const clientTotal = countCityVehicles(publishedVehicles, name);
          const apiCount = storefrontAgg?.cities[name];
          const total = clientTotal > 0 ? clientTotal : apiCount !== undefined ? apiCount : 0;
          return {
            name,
            abbr: getHomeDesktopCityStyle(name).abbr,
            total,
          };
        }),
      [publishedVehicles, storefrontAgg?.cities]
    );

    const handleCityCardClick = useCallback(
      (city: { name: string; total: number }) => {
        if (city.total > 0) {
          onSelectCity(city.name);
          return;
        }
        (addToast || noopToast)(
          t('mobile.home.cityNoListings', {
            city: city.name,
            defaultValue: `No cars in ${city.name} yet. Showing listings across India.`,
          }),
          'info'
        );
        onBrowseAllIndia?.();
      },
      [onSelectCity, onBrowseAllIndia, addToast, noopToast, t]
    );

    const categoryCounts = useMemo(
      () =>
        publishedVehicles.reduce(
          (acc, vehicle) => {
            if (vehicle?.category) {
              acc[vehicle.category] = (acc[vehicle.category] || 0) + 1;
            }
            return acc;
          },
          {} as Record<VehicleCategory, number>
        ),
      [publishedVehicles]
    );

    const categories = useMemo(
      () =>
        HOME_DISCOVERY_CATEGORIES.map(category => {
          const client = categoryCounts[category.id] || 0;
          const apiCount = storefrontAgg?.categories[category.id];
          return {
            name: category.name,
            id: category.id,
            count: apiCount !== undefined ? apiCount : client,
          };
        }),
      [categoryCounts, storefrontAgg?.categories]
    );

    // Track carousel scroll position with throttling for performance
    useEffect(() => {
      const carousel = carouselRef.current;
      if (!carousel) return;

      let ticking = false;
      const handleScroll = () => {
        if (!ticking) {
          window.requestAnimationFrame(() => {
            const scrollLeft = carousel.scrollLeft;
            const itemWidth = carousel.clientWidth;
            const currentIndex = Math.round(scrollLeft / itemWidth);
            setCarouselIndex(currentIndex);
            ticking = false;
          });
          ticking = true;
        }
      };

      carousel.addEventListener('scroll', handleScroll, { passive: true });
      return () => carousel.removeEventListener('scroll', handleScroll);
    }, [featuredVehicles.length]);

    const handleSearch = useCallback(() => {
      const trimmedQuery = searchQuery.trim();
      if (onApplyFilters) {
        // Deep-link into `/used-cars?q=...` — stays on the URL and is
        // reproducible on refresh / share.
        onApplyFilters({ query: trimmedQuery });
        return;
      }
      if (trimmedQuery) {
        onSearch(trimmedQuery);
        onNavigate(ViewEnum.USED_CARS);
      } else {
        onNavigate(ViewEnum.USED_CARS);
      }
    }, [searchQuery, onApplyFilters, onSearch, onNavigate]);

    // Kick off a one-shot voice search. Result fills the input and submits.
    // Stops any in-flight recognition (toggle-off) when already listening.
    const handleVoiceSearch = useCallback(() => {
      if (!supportsVoiceSearch) return;
      if (isListening) {
        recognitionRef.current?.stop();
        setIsListening(false);
        return;
      }
      const SR =
        (window as unknown as { SpeechRecognition?: new () => unknown }).SpeechRecognition ||
        (window as unknown as { webkitSpeechRecognition?: new () => unknown })
          .webkitSpeechRecognition;
      if (!SR) return;
      // The Web Speech API typings aren't standard across browsers; use `any`
      // locally with a tight surface area.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const rec: any = new (SR as unknown as new () => unknown)();
      rec.lang = 'en-IN';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.continuous = false;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      rec.onresult = (event: any) => {
        const transcript: string = event?.results?.[0]?.[0]?.transcript?.trim?.() ?? '';
        if (transcript) {
          setSearchQuery(transcript);
          if (onApplyFilters) {
            onApplyFilters({ query: transcript });
          } else {
            onSearch(transcript);
            onNavigate(ViewEnum.USED_CARS);
          }
        }
      };
      rec.onerror = () => setIsListening(false);
      rec.onend = () => setIsListening(false);
      recognitionRef.current = rec;
      try {
        rec.start();
        setIsListening(true);
      } catch {
        setIsListening(false);
      }
    }, [supportsVoiceSearch, isListening, onApplyFilters, onSearch, onNavigate]);

    useEffect(
      () => () => {
        try {
          recognitionRef.current?.stop();
        } catch {
          /* ignore teardown errors */
        }
      },
      []
    );

    // Budget quick-filter chips — deep-link straight to structured filters
    // so they work even if the AI proxy is offline. Prices are in INR.
    const budgetChips = useMemo<
      Array<{ key: string; label: string; filters: Record<string, string | number> }>
    >(
      () => [
        {
          key: 'under3',
          label: t('mobile.home.budget.under3'),
          filters: { maxPrice: 300000 } as Record<string, string | number>,
        },
        {
          key: '3to5',
          label: t('mobile.home.budget.3to5'),
          filters: { minPrice: 300000, maxPrice: 500000 } as Record<string, string | number>,
        },
        {
          key: '5to8',
          label: t('mobile.home.budget.5to8'),
          filters: { minPrice: 500000, maxPrice: 800000 } as Record<string, string | number>,
        },
        {
          key: '8to15',
          label: t('mobile.home.budget.8to15'),
          filters: { minPrice: 800000, maxPrice: 1500000 } as Record<string, string | number>,
        },
        {
          key: 'above15',
          label: t('mobile.home.budget.above15'),
          filters: { minPrice: 1500000 } as Record<string, string | number>,
        },
      ],
      [t]
    );

    // Popular makes / models ranked by live listing count — new catalog
    // additions surface here automatically in production. Fallback list is
    // only used while inventory is still loading.
    const popularMakes = useMemo(() => getPopularMakes(allVehicles, 9), [allVehicles]);
    const POPULAR_MAKES_FALLBACK = [
      'Maruti Suzuki',
      'Hyundai',
      'Honda',
      'Toyota',
      'Tata',
      'Mahindra',
      'Kia',
    ];
    const popularMakeLabels =
      popularMakes.length > 0 ? popularMakes.map(m => m.name) : POPULAR_MAKES_FALLBACK;

    const formatCurrency = useCallback((value: number) => {
      return new Intl.NumberFormat('en-IN', {
        style: 'currency',
        currency: 'INR',
        minimumFractionDigits: 0,
        maximumFractionDigits: 0,
      }).format(value);
    }, []);

    // Premium carousel: show featured first, then fill with other published listings.
    // (Previously we only showed `featuredVehicles` when any existed — e.g. one featured
    // row in DB meant a single card even if many listings were published.)
    const displayedFeaturedVehicles = useMemo(() => {
      const MAX_CAROUSEL = 24;
      const nonRentalFeatured = featuredVehicles.filter(
        vehicle => vehicle && vehicle.listingType !== 'rental'
      );
      const seen = new Set<number>();
      const merged: Vehicle[] = [];

      const pushUnique = (vehicle: Vehicle) => {
        if (merged.length >= MAX_CAROUSEL) return;
        if (vehicle?.id != null && !seen.has(vehicle.id)) {
          seen.add(vehicle.id);
          merged.push(vehicle);
        }
      };

      nonRentalFeatured.forEach(pushUnique);
      publishedVehicles.forEach(pushUnique);
      if (merged.length > 0) return merged;

      const activeLikeVehicles = allVehicles.filter(
        vehicle =>
          vehicle &&
          vehicle.listingType !== 'rental' &&
          vehicle.status !== 'sold' &&
          vehicle.listingStatus === 'active'
      );
      if (activeLikeVehicles.length > 0) return activeLikeVehicles.slice(0, MAX_CAROUSEL);

      const nonSoldVehicles = allVehicles.filter(
        vehicle => vehicle && vehicle.listingType !== 'rental' && vehicle.status !== 'sold'
      );
      if (nonSoldVehicles.length > 0) return nonSoldVehicles.slice(0, MAX_CAROUSEL);

      return [];
    }, [featuredVehicles, publishedVehicles, allVehicles]);

    // Cinematic hero backdrop — a real listing photo behind the hero panel,
    // heavily scrimmed so headline/search stay the star. Reuses whatever the
    // featured carousel will show first, so it's never a broken/empty image.
    const heroImage = useMemo(() => {
      const firstVehicle = displayedFeaturedVehicles[0];
      if (!firstVehicle) return null;
      const firstImage = getFirstValidImage(firstVehicle.images, firstVehicle.id);
      if (!firstImage || firstImage.startsWith('data:')) return null;
      return optimizeImageUrl(firstImage, 700, 80);
    }, [displayedFeaturedVehicles]);

    const showCatalogLoadError =
      !isCatalogLoading && displayedFeaturedVehicles.length === 0 && allVehicles.length === 0;

    return (
      <div className={HOME_SECTION_BG.page}>
        {/* Hero Section */}
        <div
          className="relative overflow-hidden bg-[#0B1020] px-4 pb-8 pt-5"
          style={{
            background: HOME_HERO_SURFACE,
          }}
        >
          {/* Cinematic backdrop — real listing photo, heavily scrimmed */}
          {heroImage && (
            <div className="home-hero-photo-bg" aria-hidden="true">
              <LazyImage
                src={heroImage}
                alt=""
                className="h-full w-full object-cover"
                width={700}
                quality={80}
                eager
                fetchPriority="high"
              />
            </div>
          )}
          {/* Subtle grid texture (purely decorative) */}
          <div
            aria-hidden="true"
            className="home-hero-grid pointer-events-none absolute inset-0 opacity-[0.07]"
            style={{
              backgroundImage:
                'linear-gradient(rgba(255,255,255,0.6) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.6) 1px, transparent 1px)',
              backgroundSize: '40px 40px',
              maskImage: 'radial-gradient(ellipse at top, black 40%, transparent 75%)',
              WebkitMaskImage: 'radial-gradient(ellipse at top, black 40%, transparent 75%)',
            }}
          />
          {[0, 1, 2, 3, 4, 5].map(i => (
            <span
              key={i}
              aria-hidden="true"
              className="home-particle"
              style={{
                left: `${10 + i * 14}%`,
                top: `${10 + (i % 3) * 22}%`,
                ['--particle-dur' as string]: `${5.5 + (i % 2) * 1.5}s`,
                ['--particle-delay' as string]: `${i * 0.55}s`,
              }}
            />
          ))}
          {/* Soft drifting orbs */}
          <div
            aria-hidden="true"
            className="animate-orb-a pointer-events-none absolute -left-10 -top-12 h-44 w-44 rounded-full opacity-50 blur-3xl"
            style={{ background: 'radial-gradient(circle, #FF6B35 0%, transparent 70%)' }}
          />
          <div
            aria-hidden="true"
            className="animate-orb-b pointer-events-none absolute -bottom-16 -right-10 h-52 w-52 rounded-full opacity-50 blur-3xl"
            style={{ background: 'radial-gradient(circle, #FF6B35 0%, transparent 70%)' }}
          />

          <div className="relative">
            <div className="hero-rise hero-rise-1 mb-4 flex justify-center">
              <div className="home-trust-badge inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/15 px-3.5 py-1.5 backdrop-blur-md">
                <span className="sparkle-pulse h-1.5 w-1.5 rounded-full bg-green-400" />
                <span className="text-[11px] font-medium tracking-wide text-white">
                  {t('home.trustBadgeVerified')}
                </span>
              </div>
            </div>

            {/* Heading */}
            <h1
              className="hero-rise hero-rise-2 hero-gradient-text mb-2 text-center text-[28px] font-bold text-white"
              style={{ letterSpacing: '-0.02em', lineHeight: 1.15 }}
            >
              {t('home.premiumUsedCars')}
            </h1>
            <p className="hero-rise hero-rise-3 mb-3 px-1 text-center text-[14px] leading-snug text-white [text-shadow:0_1px_8px_rgba(0,0,0,0.7)]">
              {t('mobile.home.heroSub')}
            </p>

            <HomeServicesHero compact />

            {/* Search Bar */}
            <div className="home-search-glow hero-rise hero-rise-4 mt-3 overflow-hidden rounded-2xl bg-white">
              <div className="flex items-center gap-2 px-3.5 py-2.5">
                <svg
                  className="h-5 w-5 flex-shrink-0 text-gray-400"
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
                  id="search-bar"
                  type="text"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && handleSearch()}
                  placeholder={t('search.placeholderMobile')}
                  aria-label={t('a11y.searchVehicles')}
                  className="min-w-0 flex-1 text-[14px] text-gray-700 placeholder-gray-400 outline-none"
                  style={{ minHeight: '44px' }}
                />
                {supportsVoiceSearch && (
                  <button
                    type="button"
                    onClick={handleVoiceSearch}
                    aria-label={isListening ? t('a11y.voiceListening') : t('a11y.voiceSearch')}
                    aria-pressed={isListening}
                    className={`flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full transition-all active:scale-95 ${
                      isListening
                        ? 'animate-pulse bg-red-50 text-red-600 ring-2 ring-red-200'
                        : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                    }`}
                    style={{ minWidth: '40px', minHeight: '40px' }}
                  >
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
                        d="M19 11a7 7 0 01-14 0m7 7v4m-4 0h8"
                      />
                      <rect x="9" y="3" width="6" height="12" rx="3" strokeWidth={2} />
                    </svg>
                  </button>
                )}
                <button
                  onClick={handleSearch}
                  aria-label={t('common.search')}
                  className="hero-cta-glow flex-shrink-0 rounded-xl bg-orange-500 px-4 py-2.5 text-[13px] font-semibold text-white transition-transform active:scale-95"
                  style={{ minHeight: '44px' }}
                >
                  {t('common.search')}
                </button>
              </div>
            </div>

            <div className="mt-3">
              <DealRoomHeroPreview compact />
            </div>

            {/* Budget quick-filter chips — the most-used filter on a mobile
              used-car app. Placed above brands so budget-first shoppers
              don't have to scroll. Natural-language queries are parsed by
              the AI search in VehicleList. */}
            <div className="hero-rise hero-rise-5 relative -mx-4 mt-3">
              <div className="scrollbar-hide flex gap-2 overflow-x-auto px-4 pb-1">
                {budgetChips.map(chip => (
                  <button
                    key={chip.key}
                    type="button"
                    onClick={() => {
                      if (onApplyFilters) {
                        onApplyFilters({ filters: chip.filters });
                      } else {
                        // Fallback (no deep-link handler wired): just navigate.
                        onNavigate(ViewEnum.USED_CARS);
                      }
                    }}
                    className="flex-shrink-0 rounded-full bg-white px-3.5 py-1.5 text-[12px] font-semibold text-orange-600 shadow-sm transition-transform active:scale-95"
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
              {/* Right-edge fade as a swipe affordance (more chips off-screen). */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute bottom-0 right-0 top-0 w-8"
                style={{
                  background: 'linear-gradient(to left, rgba(11,16,32,0.95), rgba(11,16,32,0))',
                }}
              />
            </div>

            {/* Popular brands — data-driven, ranked by live listing count so
              new makes added in production show up here automatically.
              Falls back to a conservative static list only while inventory
              is still loading (empty `allVehicles`). */}
            <div className="hero-rise hero-rise-5 relative -mx-4 mt-2">
              <div className="scrollbar-hide flex gap-2 overflow-x-auto px-4 pb-1">
                {popularMakeLabels.map(brand => (
                  <button
                    key={brand}
                    type="button"
                    onClick={() => {
                      if (onApplyFilters) {
                        onApplyFilters({ filters: { make: brand } });
                      } else {
                        onSearch(brand);
                        onNavigate(ViewEnum.USED_CARS);
                      }
                    }}
                    className="flex-shrink-0 rounded-full border border-white/20 bg-white/15 px-3 py-1.5 text-[11px] font-medium text-white backdrop-blur-md transition-colors hover:bg-white/25 active:bg-white/30"
                  >
                    {brand}
                  </button>
                ))}
              </div>
              <div
                aria-hidden="true"
                className="pointer-events-none absolute bottom-0 right-0 top-0 w-8"
                style={{
                  background: 'linear-gradient(to left, rgba(11,16,32,0.95), rgba(11,16,32,0))',
                }}
              />
            </div>
          </div>
        </div>

        <div className="space-y-3 px-4 pb-2 pt-4">
          {onBrowseAllIndia ? (
            <PopularCitiesChips
              cities={cities.map(c => ({ name: c.name, count: c.total }))}
              selectedCity={selectedCity}
              onSelectCity={name => {
                const city = cities.find(c => c.name === name);
                handleCityCardClick({ name, total: city?.total ?? 0 });
              }}
              onBrowseAllIndia={onBrowseAllIndia}
            />
          ) : null}
        </div>

        {currentUser?.role === 'customer' ? (
          <div className="px-4 pt-2">
            <ActiveDealsHomeBanner onNavigate={onNavigate} />
          </div>
        ) : null}

        {/* Continue Browsing — anon-friendly "pick up where you left off"
          strip. Only renders when the local recently-viewed list has at
          least one match against the current catalog. */}
        {continueBrowsingVehicles.length > 0 && (
          <div
            ref={continueRef}
            className={`reveal-on-scroll px-4 py-5 ${HOME_SECTION_BG.continue}`}
          >
            <div className="mb-3 flex items-end justify-between">
              <div className="space-y-0.5">
                <div className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-orange-600">
                  <span className="h-px w-4 bg-orange-300" />
                  {t('mobile.home.continue.subtitle')}
                </div>
                <h2 className="text-[18px] font-bold leading-tight tracking-tight text-gray-900">
                  {t('mobile.home.continue.title')}
                </h2>
              </div>
            </div>
            <div
              className="scrollbar-hide -mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-1"
              style={{ scrollbarWidth: 'none', WebkitOverflowScrolling: 'touch' }}
            >
              {continueBrowsingVehicles.map(vehicle => (
                <button
                  key={vehicle.id}
                  type="button"
                  onClick={() => onSelectVehicle?.(vehicle)}
                  className="w-[132px] flex-shrink-0 snap-start text-left transition-transform active:scale-[0.97]"
                  aria-label={`View ${vehicle.year} ${vehicle.make} ${vehicle.model}`}
                >
                  <div className="overflow-hidden rounded-xl border border-gray-100 bg-white shadow-sm">
                    <div className="relative h-[88px] w-full overflow-hidden bg-gray-100">
                      <LazyImage
                        src={getFirstValidImage(vehicle.images, vehicle.id)}
                        alt={`${vehicle.make} ${vehicle.model}`}
                        className="h-full w-full object-cover"
                        width={320}
                        quality={70}
                      />
                    </div>
                    <div className="px-2 py-1.5">
                      <p className="truncate text-[11px] font-semibold leading-tight text-gray-900">
                        {vehicle.year} {vehicle.make}
                      </p>
                      <p className="truncate text-[10px] leading-tight text-gray-500">
                        {vehicle.model}
                      </p>
                      <p className="mt-0.5 text-[12px] font-bold tracking-tight text-orange-600">
                        {formatCurrency(vehicle.price)}
                      </p>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Featured Vehicles Carousel */}
        {isCatalogLoading ? (
          <div
            className={`px-4 py-6 ${HOME_SECTION_BG.featured}`}
            aria-busy="true"
            aria-label={t('home.featured.title')}
          >
            <div className="mb-4 h-5 w-40 animate-pulse rounded-lg bg-gray-200" />
            <div className="flex gap-4 overflow-hidden">
              {[0, 1].map(i => (
                <div
                  key={i}
                  className="w-[85%] max-w-sm flex-shrink-0 overflow-hidden rounded-2xl border border-gray-100 bg-gray-50"
                >
                  <div className="aspect-[4/3] animate-pulse bg-gray-200" />
                  <div className="space-y-2 p-4">
                    <div className="h-4 w-3/4 animate-pulse rounded bg-gray-200" />
                    <div className="h-4 w-1/2 animate-pulse rounded bg-gray-200" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : displayedFeaturedVehicles.length > 0 ? (
          <div
            ref={featuredRef}
            className={`reveal-on-scroll px-4 py-6 ${HOME_SECTION_BG.featured}`}
          >
            <div className="mb-4 flex items-end justify-between">
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-orange-700">
                  <span className="h-px w-4 bg-orange-300" />
                  {t('home.featured.badge')}
                </div>
                <h2 className="home-section-heading text-[22px] font-bold leading-tight tracking-tight text-gray-900">
                  {t('home.featured.title')}
                </h2>
                <p className="text-[12px] leading-snug text-gray-500">
                  {t('home.featured.subtitle')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate(ViewEnum.USED_CARS)}
                className="inline-flex flex-shrink-0 items-center gap-1 px-2 py-1 text-[12px] font-semibold text-orange-700 transition-transform active:scale-95"
              >
                {t('home.recent.viewAll')}
                <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M9 5l7 7-7 7"
                  />
                </svg>
              </button>
            </div>

            <div className="relative">
              <div
                className={`pointer-events-none absolute bottom-0 left-0 top-0 w-7 bg-gradient-to-r ${HOME_SECTION_FADE.featured} z-10 to-transparent`}
                aria-hidden="true"
              />
              <div
                className={`pointer-events-none absolute bottom-0 right-0 top-0 w-7 bg-gradient-to-l ${HOME_SECTION_FADE.featured} z-10 to-transparent`}
                aria-hidden="true"
              />
              <div
                ref={carouselRef}
                className="relative z-0 -mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4"
                style={{
                  scrollbarWidth: 'none',
                  msOverflowStyle: 'none',
                  WebkitOverflowScrolling: 'touch',
                }}
              >
                {displayedFeaturedVehicles.map((vehicle, idx) => {
                  const TAP_MOVE_SLACK_PX = 56;

                  const openVehicleFromCarousel = () => {
                    carouselTapSuppressClickRef.current = true;
                    window.setTimeout(() => {
                      carouselTapSuppressClickRef.current = false;
                    }, 450);
                    onSelectVehicle?.(vehicle);
                  };

                  const handlePointerDown = (e: React.PointerEvent) => {
                    if (e.pointerType === 'mouse' && e.button !== 0) return;
                    const el = e.target as HTMLElement | null;
                    // Only skip real controls — not [role="button"] on this slide (the slide root uses it for a11y).
                    if (el?.closest?.('button, a')) return;
                    carouselPointerRef.current = {
                      pointerId: e.pointerId,
                      x: e.clientX,
                      y: e.clientY,
                      vehicleId: vehicle.id,
                    };
                  };

                  const handlePointerUp = (e: React.PointerEvent) => {
                    const el = e.target as HTMLElement | null;
                    if (el?.closest?.('button, a')) return;
                    const start = carouselPointerRef.current;
                    if (
                      !start ||
                      start.vehicleId !== vehicle.id ||
                      start.pointerId !== e.pointerId
                    ) {
                      return;
                    }
                    carouselPointerRef.current = null;
                    const dx = Math.abs(e.clientX - start.x);
                    const dy = Math.abs(e.clientY - start.y);
                    if (dx < TAP_MOVE_SLACK_PX && dy < TAP_MOVE_SLACK_PX) {
                      e.preventDefault();
                      carouselTouchRef.current = null;
                      openVehicleFromCarousel();
                    }
                  };

                  const handlePointerCancel = (e: React.PointerEvent) => {
                    const start = carouselPointerRef.current;
                    if (start && start.pointerId === e.pointerId) {
                      carouselPointerRef.current = null;
                    }
                    carouselTouchRef.current = null;
                  };

                  const handleTouchStart = (e: React.TouchEvent) => {
                    const el = e.target as HTMLElement | null;
                    if (el?.closest?.('button, a')) return;
                    const t = e.touches[0];
                    if (!t) return;
                    carouselTouchRef.current = {
                      x: t.clientX,
                      y: t.clientY,
                      vehicleId: vehicle.id,
                    };
                  };

                  const handleTouchEnd = (e: React.TouchEvent) => {
                    if (carouselTapSuppressClickRef.current) return;
                    const el = e.target as HTMLElement | null;
                    if (el?.closest?.('button, a')) return;
                    const start = carouselTouchRef.current;
                    if (!start || start.vehicleId !== vehicle.id) return;
                    carouselTouchRef.current = null;
                    const t = e.changedTouches[0];
                    if (!t) return;
                    const dx = Math.abs(t.clientX - start.x);
                    const dy = Math.abs(t.clientY - start.y);
                    if (dx < TAP_MOVE_SLACK_PX && dy < TAP_MOVE_SLACK_PX) {
                      e.preventDefault();
                      carouselPointerRef.current = null;
                      openVehicleFromCarousel();
                    }
                  };

                  const handleTouchCancel = () => {
                    carouselTouchRef.current = null;
                  };

                  const handleClick = () => {
                    if (carouselTapSuppressClickRef.current) return;
                    onSelectVehicle?.(vehicle);
                  };

                  return (
                    <div
                      key={vehicle.id}
                      className="w-[calc(100%-2rem)] flex-shrink-0 cursor-pointer touch-manipulation snap-center"
                      role="group"
                      tabIndex={0}
                      aria-label={`View ${vehicle.year} ${vehicle.make} ${vehicle.model}`}
                      onClick={handleClick}
                      onPointerDown={handlePointerDown}
                      onPointerUp={handlePointerUp}
                      onPointerCancel={handlePointerCancel}
                      onTouchStart={handleTouchStart}
                      onTouchEnd={handleTouchEnd}
                      onTouchCancel={handleTouchCancel}
                      onKeyDown={e => {
                        if ((e.key === 'Enter' || e.key === ' ') && onSelectVehicle) {
                          e.preventDefault();
                          e.stopPropagation();
                          onSelectVehicle(vehicle);
                        }
                      }}
                    >
                      <div
                        className={`${HOME_LISTING_CARD} shine-on-hover cursor-pointer overflow-hidden rounded-2xl transition-transform duration-200 active:scale-[0.98]`}
                      >
                        <div className="relative h-52 overflow-hidden">
                          <LazyImage
                            src={getFirstValidImage(vehicle.images, vehicle.id)}
                            alt={`${vehicle.make} ${vehicle.model}`}
                            className="h-full w-full object-cover transition-transform duration-500 hover:scale-105"
                            width={800}
                            quality={85}
                            eager={idx === 0}
                            fetchPriority={idx === 0 ? 'high' : 'auto'}
                          />
                          {/* Gradient Overlay */}
                          <div className="absolute inset-0 bg-gradient-to-t from-black/20 via-transparent to-transparent"></div>

                          {showVerifiedListingBadge(vehicle) && (
                            <div className="absolute left-3 top-3 flex items-center gap-1 rounded-full border border-emerald-100 bg-white/95 px-2.5 py-1 text-[10px] font-semibold text-emerald-700 shadow-sm backdrop-blur-md">
                              <svg className="h-3 w-3" fill="currentColor" viewBox="0 0 20 20">
                                <path
                                  fillRule="evenodd"
                                  d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z"
                                  clipRule="evenodd"
                                />
                              </svg>
                              {t('common.verified')}
                            </div>
                          )}
                          {/* Wishlist Button - Premium Style */}
                          <button
                            type="button"
                            onPointerDown={e => e.stopPropagation()}
                            onPointerUp={e => e.stopPropagation()}
                            onTouchStart={e => e.stopPropagation()}
                            onTouchEnd={e => e.stopPropagation()}
                            onClick={e => {
                              e.stopPropagation();
                              onToggleWishlist(vehicle.id);
                            }}
                            aria-label={
                              wishlist.includes(vehicle.id)
                                ? t('vehicle.card.wishlistRemove')
                                : t('vehicle.card.wishlistAdd')
                            }
                            className="absolute right-3 top-3 flex h-11 w-11 items-center justify-center rounded-full bg-white/95 shadow-lg backdrop-blur-md transition-all duration-300 hover:scale-110 hover:bg-white active:scale-95"
                            style={{ minWidth: '44px', minHeight: '44px' }}
                          >
                            <svg
                              className={`h-5 w-5 transition-all duration-300 ${wishlist.includes(vehicle.id) ? 'scale-110 fill-red-500 text-red-500' : 'text-gray-700'}`}
                              fill={wishlist.includes(vehicle.id) ? 'currentColor' : 'none'}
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
                        </div>
                        <div className="p-4">
                          <h3 className="mb-0.5 text-[16px] font-semibold leading-tight tracking-tight text-gray-900">
                            {vehicle.year} {vehicle.make} {vehicle.model}
                          </h3>
                          <p className="mb-2.5 text-[11px] text-gray-500">
                            EMI from ₹{estimateMobileEmi(vehicle.price).toLocaleString('en-IN')}/mo
                          </p>
                          <p className="mb-3 text-[20px] font-bold tracking-tight text-orange-600">
                            {formatCurrency(vehicle.price)}
                          </p>
                          <div className="mb-3 flex flex-wrap items-center gap-1.5 text-[11px] text-gray-600">
                            <span className="flex items-center gap-1 rounded-md border border-gray-100 bg-gray-50 px-2 py-1">
                              <svg
                                className="h-3 w-3"
                                fill="none"
                                stroke="currentColor"
                                viewBox="0 0 24 24"
                              >
                                <path
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  strokeWidth={2}
                                  d="M13 10V3L4 14h7v7l9-11h-7z"
                                />
                              </svg>
                              {vehicle.mileage.toLocaleString()} km
                            </span>
                            <span className="rounded-md border border-gray-100 bg-gray-50 px-2 py-1">
                              {vehicle.fuelType}
                            </span>
                            <span className="rounded-md border border-gray-100 bg-gray-50 px-2 py-1">
                              {vehicle.transmission}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 border-t border-gray-100 pt-2 text-[11px] text-gray-500">
                            <svg
                              className="h-3.5 w-3.5 text-orange-500"
                              fill="none"
                              stroke="currentColor"
                              viewBox="0 0 24 24"
                            >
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
                            <span className="font-medium text-gray-600">
                              {vehicle.city || 'N/A'}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Carousel Indicators */}
            {displayedFeaturedVehicles.length > 1 && (
              <div className="mt-4 flex items-center justify-center gap-2">
                {displayedFeaturedVehicles.map((_, idx) => (
                  <button
                    type="button"
                    key={idx}
                    onClick={() => {
                      if (carouselRef.current) {
                        const itemWidth = carouselRef.current.clientWidth;
                        carouselRef.current.scrollTo({
                          left: idx * itemWidth,
                          behavior: 'smooth',
                        });
                      }
                    }}
                    className={`h-2 rounded-full transition-all ${
                      idx === carouselIndex ? 'w-8 bg-orange-500' : 'w-2 bg-gray-300'
                    }`}
                  />
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className={`px-4 py-5 ${HOME_SECTION_BG.featured}`}>
            <div className="rounded-xl border border-dashed border-gray-200 bg-gray-50 p-4 text-center">
              <p className="mb-1 font-semibold text-gray-800">
                {showCatalogLoadError
                  ? t('toast.vehiclesLoadFailedShort')
                  : t('mobile.home.noFeatured')}
              </p>
              <p className="mb-4 text-sm text-gray-500">{t('mobile.home.browseHint')}</p>
              <div className="flex flex-col gap-2">
                {showCatalogLoadError && onRetryCatalogLoad && (
                  <button
                    type="button"
                    onClick={() => onRetryCatalogLoad()}
                    className="w-full rounded-lg border border-orange-500 px-4 py-2 font-semibold text-orange-600 transition-transform active:scale-95"
                    style={{ minHeight: '44px' }}
                  >
                    {t('listings.retry')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onNavigate(ViewEnum.USED_CARS)}
                  className="w-full rounded-lg bg-orange-500 px-4 py-2 font-semibold text-white transition-transform active:scale-95"
                  style={{ minHeight: '44px' }}
                >
                  {t('mobile.home.browseAllCars')}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Categories Section - Compact Mobile Tiles */}
        <section
          ref={categoriesRef}
          className={`reveal-on-scroll px-4 py-6 ${HOME_SECTION_BG.categories}`}
          aria-labelledby="mobile-home-categories-heading"
        >
          <div className="mb-4 flex items-end justify-between">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-orange-600">
                <span className="h-px w-4 bg-orange-300" />
                {t('mobile.home.eyebrow.browse', { defaultValue: 'Browse' })}
              </div>
              <h2
                id="mobile-home-categories-heading"
                className="text-[20px] font-bold leading-tight tracking-tight text-gray-900"
              >
                {t('home.categories.title')}
              </h2>
              <p className="text-[12px] leading-snug text-gray-500">{t('mobile.home.quickTaps')}</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate(ViewEnum.USED_CARS)}
              className="flex items-center gap-1 rounded-lg px-2 py-1 text-sm font-semibold text-orange-500 transition-all hover:bg-orange-50 active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100"
            >
              {t('home.recent.viewAll')}
              <svg
                className="h-4 w-4"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M9 5l7 7-7 7"
                />
              </svg>
            </button>
          </div>
          <HomeCategoryTiles
            categories={categories}
            onSelectCategory={onSelectCategory}
            variant="mobile"
          />
        </section>

        {/* Cities Section — Premium "Skyline" location cards.
          A coloured gradient header carries the city's identity (high recall),
          and a clean white footer carries the data with proper contrast for
          the count chip. Replaces the older circular tiles where the
          glassmorphic count badge was hard to read on top of the gradient. */}
        <section
          ref={citiesRef}
          className={`reveal-on-scroll px-4 pb-2 pt-6 ${HOME_SECTION_BG.cities}`}
          aria-labelledby="mobile-home-locations-heading"
        >
          <div className="mb-4 flex items-end justify-between">
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-orange-600">
                <span className="h-px w-4 bg-orange-300" />
                {t('mobile.home.exploreLocation')}
              </div>
              <h2
                id="mobile-home-locations-heading"
                className="text-[22px] font-extrabold leading-tight tracking-tight text-gray-900"
              >
                {t('home.popularCities.label', { defaultValue: 'Popular cities' })}
              </h2>
              <p className="text-[12.5px] leading-snug text-gray-500">
                {t('home.cities.subtitle')}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate(ViewEnum.USED_CARS)}
              className="flex items-center gap-0.5 rounded-lg px-2.5 py-1.5 text-sm font-semibold text-orange-500 transition-all hover:bg-orange-50 active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100"
            >
              {t('home.recent.viewAll')}
              <svg
                className="h-4 w-4"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M9 5l7 7-7 7"
                />
              </svg>
            </button>
          </div>
          <HomeCityGrid cities={cities} onSelectCity={handleCityCardClick} variant="mobile" />
        </section>

        {/* Recommendations */}
        {localizedRecommendations.length > 0 && (
          <div
            ref={recsRef}
            className={`reveal-on-scroll px-4 py-6 ${HOME_SECTION_BG.recommendations}`}
          >
            <div className="mb-4 flex items-end justify-between">
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-orange-600">
                  <span className="h-px w-4 bg-orange-300" />
                  {t('mobile.home.eyebrow.forYou', { defaultValue: 'For You' })}
                </div>
                <h2 className="text-[20px] font-bold leading-tight tracking-tight text-gray-900">
                  {t('mobile.home.recommended')}
                </h2>
              </div>
              <button
                onClick={() => onNavigate(ViewEnum.USED_CARS)}
                className="flex items-center gap-1 text-[12px] font-semibold text-orange-600 transition-transform active:scale-95"
              >
                {t('home.recent.viewAll')}
                <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M9 5l7 7-7 7"
                  />
                </svg>
              </button>
            </div>
            <div className="space-y-4">
              {localizedRecommendations.slice(0, 5).map(vehicle => (
                <MobileVehicleCard
                  key={vehicle.id}
                  vehicle={vehicle}
                  onSelect={onSelectVehicle}
                  isInWishlist={wishlist.includes(vehicle.id)}
                  isInCompare={comparisonList.includes(vehicle.id)}
                  isCompareDisabled={isCompareDisabledForVehicle(
                    vehicle,
                    comparisonList,
                    comparisonCategory
                  )}
                  onToggleWishlist={onToggleWishlist}
                  onToggleCompare={onToggleCompare}
                />
              ))}
            </div>
          </div>
        )}

        {/* Sell Your Car CTA */}
        <div ref={sellRef} className="reveal-on-scroll px-4 pb-4 pt-6">
          <div
            className="relative overflow-hidden rounded-2xl border border-white/10 p-5 text-white"
            style={{ background: HOME_HERO_SURFACE }}
          >
            {/* Decorative orbs */}
            <div
              aria-hidden="true"
              className="absolute -right-10 -top-10 h-32 w-32 rounded-full bg-white/10 blur-2xl"
            />
            <div
              aria-hidden="true"
              className="absolute -bottom-12 -left-8 h-28 w-28 rounded-full bg-orange-300/20 blur-2xl"
            />
            <div className="relative">
              <div className="mb-2 inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/15 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider backdrop-blur-sm">
                <span className="sparkle-pulse h-1 w-1 rounded-full bg-green-400" />
                {t('mobile.home.eyebrow.listFast', { defaultValue: 'List in 60s' })}
              </div>
              <h2 className="mb-1 text-[20px] font-bold leading-tight tracking-tight">
                {t('mobile.home.readyToSell')}
              </h2>
              <p className="mb-4 text-[13px] leading-snug text-white/85">
                {t('mobile.home.listVehicle')}
              </p>
              <button
                onClick={() => onNavigate(ViewEnum.SELL_CAR)}
                className="hero-cta-glow w-full rounded-xl bg-white py-3 text-[14px] font-semibold text-orange-600 transition-transform active:scale-[0.98]"
                style={{ minHeight: '48px' }}
              >
                {t('nav.sellCar')}
              </button>
            </div>
          </div>
        </div>

        {/* ReRide Parking */}
        <HomeParkingSection compact />

        {/* Popular dealers */}
        <div ref={trendingRef} className={`reveal-on-scroll px-4 py-8 ${HOME_SECTION_BG.trending}`}>
          <div className="space-y-3 text-center">
            <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.15em] text-orange-700">
              <svg className="h-3.5 w-3.5" fill="currentColor" viewBox="0 0 24 24" aria-hidden>
                <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
              </svg>
              {t('home.trending.badge')}
            </span>
            <h2 className="text-[22px] font-bold leading-tight tracking-tight text-gray-900">
              {t('home.trending.title')}
            </h2>
            <p className="mx-auto max-w-sm text-[13px] leading-snug text-gray-600">
              {t('home.trending.subtitle')}
            </p>
            <button
              type="button"
              onClick={() => onNavigate(ViewEnum.DEALER_PROFILES)}
              className="mx-auto mt-2 inline-flex items-center gap-2 rounded-full bg-orange-500 px-6 py-2.5 text-[13px] font-semibold text-white shadow-md transition-colors active:bg-orange-600"
            >
              {t('home.trending.viewAll')}
              <svg
                className="h-3.5 w-3.5"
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
            </button>
          </div>
        </div>

        {/* Car Services marketing — parity with desktop Home service section. */}
        <div
          ref={serviceRef}
          className="reveal-on-scroll relative mx-4 mb-8 overflow-hidden rounded-2xl px-4 py-8 text-white"
          style={{ background: HOME_HERO_SURFACE }}
        >
          <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
            <div
              className="absolute -right-12 -top-16 h-48 w-48 rounded-full opacity-40 blur-3xl"
              style={{ background: 'radial-gradient(circle, #FF6B35 0%, transparent 70%)' }}
            />
            <div
              className="absolute -bottom-20 -left-10 h-52 w-52 rounded-full opacity-40 blur-3xl"
              style={{ background: 'radial-gradient(circle, #FF6B35 0%, transparent 70%)' }}
            />
          </div>
          <div className="relative text-center">
            <span className="mb-3 inline-flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.15em] text-white/80">
              <span className="h-px w-5 bg-white/40" />
              {t('home.service.badge')}
              <span className="h-px w-5 bg-white/40" />
            </span>
            <h2 className="mb-2 text-[22px] font-bold leading-tight tracking-tight text-white">
              {t('home.service.title')}
            </h2>
            <p className="mb-6 text-[13px] leading-snug text-white/85">
              {t('home.service.subtitle')}
            </p>
            <div className="space-y-3 text-left">
              {[
                {
                  icon: 'M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z',
                  color: 'bg-blue-500',
                  title: t('home.service.card1Title'),
                  desc: t('home.service.card1Desc'),
                },
                {
                  icon: 'M13 10V3L4 14h7v7l9-11h-7z',
                  color: 'bg-green-500',
                  title: t('home.service.card2Title'),
                  desc: t('home.service.card2Desc'),
                },
                {
                  icon: 'M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z',
                  color: 'bg-orange-500',
                  title: t('home.service.card3Title'),
                  desc: t('home.service.card3Desc'),
                },
              ].map(card => (
                <div
                  key={card.title}
                  className="flex items-start gap-3 rounded-xl border border-white/20 bg-white/10 p-4 backdrop-blur-xl"
                >
                  <div
                    className={`h-10 w-10 ${card.color} flex flex-shrink-0 items-center justify-center rounded-lg shadow-md`}
                  >
                    <svg
                      className="h-5 w-5 text-white"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                      aria-hidden
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d={card.icon}
                      />
                    </svg>
                  </div>
                  <div className="min-w-0">
                    <h3 className="mb-0.5 text-[14px] font-semibold tracking-tight text-white">
                      {card.title}
                    </h3>
                    <p className="text-[12px] leading-relaxed text-white/80">{card.desc}</p>
                  </div>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() => onNavigate(ViewEnum.CAR_SERVICES)}
              className="mt-5 w-full rounded-xl border border-white/25 bg-white/15 py-3 text-[14px] font-semibold text-white backdrop-blur-sm transition-transform hover:bg-white/20 active:scale-[0.98] active:bg-white/25"
              style={{ minHeight: '48px' }}
            >
              {t('nav.carServices')}
            </button>
            <button
              type="button"
              onClick={() => onNavigate(ViewEnum.PARKING)}
              className="mt-2 w-full rounded-xl border border-white/40 py-3 text-[14px] font-semibold text-white transition-transform active:scale-[0.98]"
              style={{ minHeight: '48px' }}
            >
              {t('nav.parking', { defaultValue: 'Rent or list parking' })}
            </button>
          </div>
        </div>
      </div>
    );
  }
);

MobileHomePage.displayName = 'MobileHomePage';

export default MobileHomePage;
