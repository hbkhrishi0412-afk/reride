import React, { useState, useMemo, useRef, useEffect, useLayoutEffect } from 'react';
import { useTranslation } from 'react-i18next';
import VehicleCard from './VehicleCard.js';
import MobileVehicleCard from './MobileVehicleCard.js';
import MobileMarketplaceFilterModal from './MobileMarketplaceFilterModal.js';
import MobileSortSheet from './MobileSortSheet.js';
import {
  MOBILE_PRICE_BUCKETS,
  vehicleMatchesPriceBuckets,
  getMobileFilterCategoryActiveMap,
} from './mobileFilterTypes.js';
import type { MobileFilterCategoryId } from './mobileFilterTypes.js';
import useIsMobileApp from '../hooks/useIsMobileApp.js';
import type { Vehicle, VehicleCategory, SavedSearch, SearchFilters } from '../types.js';
import { VehicleCategory as CategoryEnum } from '../types.js';
import VehicleTile from './VehicleTile.js';
import VehicleTileSkeleton from './VehicleTileSkeleton.js';
import VirtualizedTileResults from './VehicleList/VirtualizedTileResults.js';
import CompareListBanner from './CompareListBanner.js';
import { saveSearch as saveBuyerSearch } from '../services/buyerService.js';
import { getVehicleData } from '../services/vehicleDataService.js';
import { logInfo, logError } from '../utils/logger.js';
import { matchesLocation, matchesStateFilter } from '../utils/cityMapping.js';
import { isCompareDisabledForVehicle } from '../utils/compareList.js';
import { analyzeVehiclePricing, findSimilarVehicles } from '../utils/vehiclePricing.js';
import type { BuyerVisibleDealLabel } from '../utils/vehiclePricing.js';
import type { VehicleData } from '../types.js';
import type { VehicleMake, VehicleModel } from '../vehicleDataTypes.js';
import ListingTrustFilterBar from './ListingTrustFilterBar.js';
import { useApp } from './AppProvider';
import { compareVehiclesForListingSort } from '../utils/vehicleListSort.js';
import type { TrustFilterValue } from '../utils/listingTrust.js';
import { vehicleMatchesTrustFilter } from '../utils/listingTrust.js';
import { trackEvent, trackSearch } from '../utils/analytics.js';
// Lazy load location data when needed

interface VehicleListProps {
  vehicles: Vehicle[];
  onSelectVehicle: (vehicle: Vehicle) => void;
  isLoading: boolean;
  comparisonList: number[];
  comparisonCategory?: string | null;
  onToggleCompare: (id: number) => void;
  onClearCompare: () => void;
  onOpenCompare?: () => void;
  wishlist: number[];
  onToggleWishlist: (id: number) => void;
  categoryTitle?: string;
  initialCategory?: VehicleCategory | 'ALL';
  initialSearchQuery?: string;
  /**
   * Deterministic filters applied on mount / when the reference changes.
   * Use this for deep-linked chip clicks (budget, brand) instead of
   * round-tripping a natural-language string through the AI parser —
   * URL query params — applied deterministically without external AI services.
   */
  initialFilters?: Partial<SearchFilters>;
  isWishlistMode?: boolean;
  onViewSellerProfile: (sellerEmail: string) => void;
  userLocation?: string;
  currentUser?: { email: string; name: string } | null;
  onSaveSearch?: (search: SavedSearch) => void;
  selectedCity?: string;
  onCityChange?: (city: string) => void;
  /** Total vehicles from source (before filters). When 0 and catalog not ready, show load-error with Retry. */
  sourceVehicleCount?: number;
  /**
   * True after the published catalog fetch settled (success or empty).
   * When false and the source list is empty, show "Unable to load" + Retry instead of "No Vehicles Found".
   */
  catalogReady?: boolean;
  /** Called when user taps Retry in the "Unable to load vehicles" state. */
  onRetryLoadVehicles?: () => void | Promise<void>;
  /** Optional CTA when wishlist/filter results are empty */
  onBrowseAll?: () => void;
  /**
   * Fetch/append the next server page into the global catalog when the client
   * has exhausted locally loaded rows but the API still has more.
   * Returns true if more pages may remain.
   */
  onRequestMoreVehicles?: () => Promise<boolean>;
  /**
   * Called when the buyer changes the Category filter so the parent can sync
   * app state and refetch published listings for that category (or all).
   */
  onCategoryChange?: (category: VehicleCategory | 'ALL') => void | Promise<void>;
  /** Server-reported published catalog total (for "Showing X of Y" when available). */
  catalogTotal?: number;
}

// Base items per page - optimized for performance (10-12 vehicles per load)
const BASE_ITEMS_PER_PAGE = 12;
/** Desktop list (tile) view: virtualize rows once enough items are paginated in. */
const VIRTUALIZE_TILE_THRESHOLD = 12;

/** Scroll root id set on MobileLayout `<main>` — avoids walking the tree and fixes IO root when overflow is scrollable but heights match before paint. */
const MOBILE_SCROLL_ROOT_ID = 'mobile-app-scroll-root';

/** Nearest scrollable ancestor — IntersectionObserver defaults to the viewport, which breaks load-more inside MobileLayout's overflow-y main. */
function getScrollableAncestor(el: Element | null): Element | null {
  if (typeof document === 'undefined' || !el) return null;
  const designated = document.getElementById(MOBILE_SCROLL_ROOT_ID);
  if (designated && designated.contains(el)) {
    return designated;
  }
  let node: Element | null = el.parentElement;
  while (node && node !== document.documentElement) {
    const style = window.getComputedStyle(node);
    const oy = style.overflowY;
    // Do not require scrollHeight > clientHeight: the root is still the correct IO root for overflow:auto/scroll even when content is short or layout is mid-paint.
    if (oy === 'auto' || oy === 'scroll' || oy === 'overlay') {
      return node;
    }
    node = node.parentElement;
  }
  return null;
}

// Amazon/Flipkart-style skeleton loader with shimmer effect
const VehicleCardSkeleton: React.FC = () => (
  <div className="relative overflow-hidden rounded-xl border border-gray-100 bg-white shadow-sm">
    <div className="skeleton relative aspect-[4/3] w-full overflow-hidden"></div>
    <div className="p-3">
      <div className="mb-1.5 flex items-start justify-between">
        <div className="skeleton h-4 w-3/5 rounded"></div>
        <div className="skeleton h-4 w-1/5 rounded"></div>
      </div>
      <div className="skeleton mb-2 h-3 w-1/3 rounded"></div>
      <div className="mb-2 grid grid-cols-3 gap-1">
        <div className="skeleton h-3 w-full rounded"></div>
        <div className="skeleton h-3 w-full rounded"></div>
        <div className="skeleton h-3 w-full rounded"></div>
      </div>
      <div className="my-2 h-px bg-gray-200"></div>
      <div className="skeleton h-5 w-2/5 rounded"></div>
    </div>
  </div>
);

const MIN_PRICE = 50000;
const MAX_PRICE = 5000000;
const MIN_MILEAGE = 0;
const MAX_MILEAGE = 200000;

/** Haystack for client text match when AI parse fails or returns wrong casing. */
function vehicleSearchHaystack(v: Vehicle): string {
  return [
    v.make,
    v.model,
    v.variant,
    v.year != null ? String(v.year) : '',
    v.registrationYear != null ? String(v.registrationYear) : '',
    v.city,
    v.location,
    v.state,
    v.description,
    v.fuelType,
    v.transmission,
    v.color,
    ...(Array.isArray(v.features) ? v.features : []),
  ]
    .filter(x => x != null && String(x).trim() !== '')
    .join(' ')
    .toLowerCase();
}

/** Every token (length ≥2) must appear in haystack; single-char queries match as substring. */
function vehicleMatchesSearchText(v: Vehicle, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const hay = vehicleSearchHaystack(v);
  const tokens = q.split(/\s+/).filter(t => t.length >= 2);
  if (tokens.length === 0) return hay.includes(q);
  return tokens.every(t => hay.includes(t));
}

function resolveMakeFromList(parsed: string | undefined, makes: string[]): string | null {
  if (!parsed?.trim() || makes.length === 0) return null;
  const p = parsed.trim().toLowerCase();
  const exact = makes.find(m => m.toLowerCase().trim() === p);
  if (exact) return exact;
  return makes.find(m => p.includes(m.toLowerCase()) || m.toLowerCase().includes(p)) ?? null;
}

function resolveModelFromVehicles(
  parsed: string | undefined,
  canonicalMake: string,
  vehicleList: Vehicle[]
): string | null {
  if (!parsed?.trim() || !canonicalMake) return null;
  const models = [
    ...new Set(
      (vehicleList || [])
        .filter(v => v.make && v.make.toLowerCase() === canonicalMake.toLowerCase())
        .map(v => v.model)
        .filter(Boolean)
    ),
  ] as string[];
  if (models.length === 0) return null;
  const p = parsed.trim().toLowerCase();
  const exact = models.find(m => m.toLowerCase().trim() === p);
  if (exact) return exact;
  return models.find(m => p.includes(m.toLowerCase()) || m.toLowerCase().includes(p)) ?? null;
}

function resolveStringFromList(parsed: string | undefined, options: string[]): string | null {
  if (!parsed?.trim() || options.length === 0) return null;
  const p = parsed.trim().toLowerCase();
  const exact = options.find(o => o.toLowerCase().trim() === p);
  if (exact) return exact;
  return options.find(o => p.includes(o.toLowerCase()) || o.toLowerCase().includes(p)) ?? null;
}

function resolveCategoryFromParse(
  raw: string | undefined,
  categories: string[]
): VehicleCategory | null {
  if (!raw?.trim() || categories.length === 0) return null;
  const p = raw.trim().toLowerCase().replace(/_/g, '-').replace(/\s+/g, '-').trim();
  const norm = (c: string) =>
    String(c).toLowerCase().replace(/_/g, '-').replace(/\s+/g, '-').trim();
  const exact = categories.find(c => norm(c) === p);
  if (exact) return exact as VehicleCategory;
  return (
    (categories.find(c => norm(c).includes(p) || p.includes(norm(c))) as
      | VehicleCategory
      | undefined) ?? null
  );
}

function fuelsAndTransmissionsForScope(
  vehicleList: Vehicle[],
  cat: VehicleCategory | 'ALL',
  make: string,
  model: string
): { fuels: string[]; transmissions: string[] } {
  let list = vehicleList || [];
  if (cat !== 'ALL' && cat) {
    list = list.filter(v => {
      if (!v.category) return false;
      const vc = String(v.category).toLowerCase().replace(/_/g, '-').replace(/\s+/g, '-').trim();
      const fc = String(cat).toLowerCase().replace(/_/g, '-').replace(/\s+/g, '-').trim();
      return vc === fc;
    });
  }
  if (make.trim()) {
    list = list.filter(v => v.make?.toLowerCase().trim() === make.toLowerCase().trim());
  }
  if (model.trim()) {
    list = list.filter(v => v.model?.toLowerCase().trim() === model.toLowerCase().trim());
  }
  const fuels = [...new Set(list.map(v => v.fuelType).filter(Boolean))] as string[];
  const transmissions = [...new Set(list.map(v => v.transmission).filter(Boolean))] as string[];
  return { fuels, transmissions };
}

type OwnershipFilterValue = '' | '1' | '2' | '3plus';

function normalizeParsedOwnership(raw: string | undefined): OwnershipFilterValue | '' {
  if (!raw?.trim()) return '';
  const s = raw.trim().toLowerCase();
  if (s === '1' || s === 'first' || s.includes('first owner')) return '1';
  if (s === '2' || s === 'second' || s.includes('second owner')) return '2';
  if (s === '3plus' || s.includes('third owner') || s.includes('3+') || s.includes('fourth'))
    return '3plus';
  return '';
}

interface VehicleListFilterSnapshot {
  categoryFilter: VehicleCategory | 'ALL';
  makeFilter: string;
  modelFilter: string;
  priceRange: { min: number; max: number };
  selectedPriceBuckets: string[];
  mileageRange: { min: number; max: number };
  fuelTypeFilter: string;
  yearFilter: string;
  stateFilter: string;
  isStateFilterUserSet: boolean;
  selectedCity: string | undefined;
  transmissionFilter: string;
  ownershipFilter: OwnershipFilterValue;
  trustFilter: TrustFilterValue;
  yearBounds: { min: number | null; max: number | null };
}

function matchesVehicleFilters(
  vehicle: Vehicle,
  snap: VehicleListFilterSnapshot,
  searchQuery: string
): boolean {
  if (snap.categoryFilter !== 'ALL' && snap.categoryFilter) {
    if (!vehicle.category) return false;
    const vehicleCategory = String(vehicle.category)
      .toLowerCase()
      .replace(/_/g, '-')
      .replace(/\s+/g, '-')
      .trim();
    const filterCategory = String(snap.categoryFilter)
      .toLowerCase()
      .replace(/_/g, '-')
      .replace(/\s+/g, '-')
      .trim();
    if (vehicleCategory !== filterCategory) return false;
  }
  if (snap.makeFilter && snap.makeFilter.trim() !== '') {
    // Alias-aware comparison so a short chip value like "Maruti" still matches
    // the canonical catalog value "Maruti Suzuki" (and vice-versa). Keeps
    // exact match as the primary check to avoid false positives.
    const vm = vehicle.make?.toLowerCase().trim() ?? '';
    const fm = snap.makeFilter.toLowerCase().trim();
    if (!vm) return false;
    if (vm !== fm && !vm.includes(fm) && !fm.includes(vm)) return false;
  }
  if (snap.modelFilter && snap.modelFilter.trim() !== '') {
    const vmo = vehicle.model?.toLowerCase().trim() ?? '';
    const fmo = snap.modelFilter.toLowerCase().trim();
    if (!vmo) return false;
    if (vmo !== fmo && !vmo.includes(fmo) && !fmo.includes(vmo)) return false;
  }
  if (snap.selectedPriceBuckets.length > 0) {
    if (!vehicleMatchesPriceBuckets(vehicle.price, snap.selectedPriceBuckets)) return false;
  } else if (vehicle.price != null && typeof vehicle.price === 'number') {
    if (vehicle.price < snap.priceRange.min || vehicle.price > snap.priceRange.max) return false;
  }
  if (vehicle.mileage != null && typeof vehicle.mileage === 'number') {
    if (vehicle.mileage < snap.mileageRange.min || vehicle.mileage > snap.mileageRange.max)
      return false;
  }
  if (snap.fuelTypeFilter && snap.fuelTypeFilter.trim() !== '') {
    if (vehicle.fuelType?.toLowerCase().trim() !== snap.fuelTypeFilter.toLowerCase().trim())
      return false;
  }
  if (snap.yearFilter && snap.yearFilter !== '0' && snap.yearFilter.trim() !== '') {
    const filterYear = Number(snap.yearFilter);
    if (isNaN(filterYear) || vehicle.year !== filterYear) return false;
  } else {
    if (snap.yearBounds.min != null && vehicle.year < snap.yearBounds.min) return false;
    if (snap.yearBounds.max != null && vehicle.year > snap.yearBounds.max) return false;
  }
  const cityScopeActive = Boolean(snap.selectedCity?.trim());
  if (cityScopeActive) {
    if (!matchesLocation(vehicle.city, vehicle.state, snap.selectedCity)) return false;
  } else if (snap.stateFilter && snap.stateFilter.trim() !== '' && snap.isStateFilterUserSet) {
    if (!matchesStateFilter(vehicle.city, vehicle.state, snap.stateFilter)) return false;
  }
  if (snap.transmissionFilter && snap.transmissionFilter.trim() !== '') {
    if (vehicle.transmission?.toLowerCase().trim() !== snap.transmissionFilter.toLowerCase().trim())
      return false;
  }
  if (snap.ownershipFilter) {
    const n = vehicle.noOfOwners;
    if (typeof n !== 'number' || Number.isNaN(n)) return false;
    if (snap.ownershipFilter === '1' && n !== 1) return false;
    if (snap.ownershipFilter === '2' && n !== 2) return false;
    if (snap.ownershipFilter === '3plus' && n < 3) return false;
  }
  if (snap.trustFilter && !vehicleMatchesTrustFilter(vehicle, snap.trustFilter)) return false;
  if (!vehicleMatchesSearchText(vehicle, searchQuery)) return false;
  return true;
}

const VehicleList: React.FC<VehicleListProps> = React.memo(
  ({
    vehicles,
    onSelectVehicle,
    isLoading,
    comparisonList,
    comparisonCategory = null,
    onToggleCompare,
    onClearCompare,
    onOpenCompare,
    wishlist,
    onToggleWishlist,
    categoryTitle,
    initialCategory = 'ALL',
    initialSearchQuery = '',
    initialFilters,
    isWishlistMode = false,
    onViewSellerProfile,
    userLocation = '',
    currentUser,
    onSaveSearch,
    selectedCity,
    onCityChange,
    sourceVehicleCount,
    catalogReady,
    onRetryLoadVehicles,
    onBrowseAll,
    onRequestMoreVehicles,
    onCategoryChange,
    catalogTotal,
  }) => {
    const showCatalogLoadError =
      sourceVehicleCount === 0 && Boolean(onRetryLoadVehicles) && catalogReady === false;
    const [searchQuery, setSearchQuery] = useState(initialSearchQuery);

    // Vehicle data for filters
    const [vehicleData, setVehicleData] = useState<VehicleData | null>(null);
    const [isLoadingVehicleData, setIsLoadingVehicleData] = useState(true);

    // Lazy load location data
    const [indianStates, setIndianStates] = useState<Array<{ name: string; code: string }>>([]);

    // Load vehicle data for filters with caching
    useEffect(() => {
      const loadVehicleDataForFilters = async () => {
        try {
          setIsLoadingVehicleData(true);

          // Check cache first
          try {
            const cachedData = localStorage.getItem('reRideVehicleDataFilters');
            if (cachedData) {
              const { data: cached, timestamp } = JSON.parse(cachedData);
              if (Date.now() - timestamp < 5 * 60 * 1000) {
                setVehicleData(cached);
                setIsLoadingVehicleData(false);
                return;
              }
            }
          } catch {
            /* storage unavailable */
          }

          const data = await getVehicleData();
          setVehicleData(data);

          // Cache the data
          try {
            localStorage.setItem(
              'reRideVehicleDataFilters',
              JSON.stringify({
                data,
                timestamp: Date.now(),
              })
            );
          } catch {
            /* storage unavailable */
          }

          // Logging handled by logger utility
        } catch (error) {
          // Error logging handled by logger utility
        } finally {
          setIsLoadingVehicleData(false);
        }
      };

      loadVehicleDataForFilters();

      // Refresh the filter dropdowns whenever admin updates the vehicle catalog
      // (bulk upload or inline edits). Without this, VehicleList keeps serving
      // its 5-minute cached copy and the newly added makes/models don't appear.
      const handleVehicleDataUpdated = (event: Event) => {
        const detail = (event as CustomEvent).detail;
        if (detail && detail.vehicleData) {
          setVehicleData(detail.vehicleData);
          try {
            localStorage.setItem(
              'reRideVehicleDataFilters',
              JSON.stringify({ data: detail.vehicleData, timestamp: Date.now() })
            );
          } catch {
            /* storage unavailable */
          }
        } else {
          // Fallback: re-fetch from API if the event didn't carry a payload
          loadVehicleDataForFilters();
        }
      };

      const handleStorageChange = (event: StorageEvent) => {
        if (event.key === 'reRideVehicleData' && event.newValue) {
          try {
            const parsed = JSON.parse(event.newValue);
            setVehicleData(parsed);
            localStorage.setItem(
              'reRideVehicleDataFilters',
              JSON.stringify({ data: parsed, timestamp: Date.now() })
            );
          } catch {
            /* ignore malformed storage value */
          }
        }
      };

      window.addEventListener('vehicleDataUpdated', handleVehicleDataUpdated as EventListener);
      window.addEventListener('storage', handleStorageChange);
      return () => {
        window.removeEventListener('vehicleDataUpdated', handleVehicleDataUpdated as EventListener);
        window.removeEventListener('storage', handleStorageChange);
      };
    }, []);

    const [makeFilter, setMakeFilter] = useState('');
    const [modelFilter, setModelFilter] = useState('');
    const [priceRange, setPriceRange] = useState({ min: MIN_PRICE, max: MAX_PRICE });
    const [mileageRange, setMileageRange] = useState({ min: MIN_MILEAGE, max: MAX_MILEAGE });
    const [fuelTypeFilter, setFuelTypeFilter] = useState('');
    const [transmissionFilter, setTransmissionFilter] = useState('');
    const [ownershipFilter, setOwnershipFilter] = useState<OwnershipFilterValue>('');
    const [trustFilter, setTrustFilter] = useState<TrustFilterValue>('');
    const [selectedPriceBuckets, setSelectedPriceBuckets] = useState<string[]>([]);
    const [yearFilter, setYearFilter] = useState('0');
    const [yearBounds, setYearBounds] = useState<{ min: number | null; max: number | null }>({
      min: null,
      max: null,
    });
    const [stateFilter, setStateFilter] = useState('');
    const [isStateFilterUserSet, setIsStateFilterUserSet] = useState(false); // Track if state filter was explicitly set by user
    const [sortOrder, setSortOrder] = useState('YEAR_DESC');
    const [categoryFilter, setCategoryFilter] = useState<VehicleCategory | 'ALL'>(
      initialCategory || 'ALL'
    );
    const [currentPage, setCurrentPage] = useState(1);
    const [isDesktopFilterVisible, setIsDesktopFilterVisible] = useState(true);
    const [viewMode, setViewMode] = useState<'grid' | 'tile'>('grid');
    const [isLoadingMore, setIsLoadingMore] = useState(false);
    // Default false — true here left "Loading more..." stuck when page 1 already had the full catalog.
    const [serverHasMore, setServerHasMore] = useState(false);
    const [isBackgroundHydratingVehicles, setIsBackgroundHydratingVehicles] = useState(false);
    const loadMoreRef = useRef<HTMLDivElement>(null);
    const hasMoreRef = useRef(false);
    const isLoadingMoreRef = useRef(false);
    const currentPageRef = useRef(1);
    const totalPagesRef = useRef(1);

    // Infinite scroll pagination - load 12 vehicles at a time

    // Mobile modal state
    const [isFilterModalOpen, setIsFilterModalOpen] = useState(false);
    const [tempFilters, setTempFilters] = useState({
      categoryFilter: initialCategory,
      makeFilter: '',
      modelFilter: '',
      priceRange: { min: MIN_PRICE, max: MAX_PRICE },
      mileageRange: { min: MIN_MILEAGE, max: MAX_MILEAGE },
      fuelTypeFilter: '',
      transmissionFilter: '',
      ownershipFilter: '' as OwnershipFilterValue,
      selectedPriceBuckets: [] as string[],
      yearFilter: '0',
      yearMin: null as number | null,
      yearMax: null as number | null,
      stateFilter: '',
    });
    const [mobileFilterCategory, setMobileFilterCategory] =
      useState<MobileFilterCategoryId>('price');
    const [isSortSheetOpen, setIsSortSheetOpen] = useState(false);
    const [initialStateFilter, setInitialStateFilter] = useState('');
    const [initialIsStateFilterUserSet, setInitialIsStateFilterUserSet] = useState(false);

    // Mobile app detection
    const { isMobileApp } = useIsMobileApp();
    const { t } = useTranslation();
    const { addToast } = useApp();
    const sortOptions = useMemo(
      () => ({
        YEAR_DESC: t('listings.sort.yearDesc'),
        RATING_DESC: t('listings.sort.ratingDesc'),
        DISCLOSURE_DESC: t('listings.sort.disclosureDesc'),
        PRICE_ASC: t('listings.sort.priceAsc'),
        PRICE_DESC: t('listings.sort.priceDesc'),
      }),
      [t]
    );

    useEffect(() => {
      const handleHydrationStatus = (event: Event) => {
        const detail = (event as CustomEvent).detail || {};
        const status = detail.status;
        if (status === 'start') {
          setIsBackgroundHydratingVehicles(true);
        } else if (status === 'done' || status === 'error') {
          setIsBackgroundHydratingVehicles(false);
        }
      };

      window.addEventListener('vehiclesBackgroundHydration', handleHydrationStatus);
      return () => {
        window.removeEventListener('vehiclesBackgroundHydration', handleHydrationStatus);
      };
    }, []);

    // Prefer categories that actually appear on published listings; fall back to
    // admin vehicleData / enum so the filter stays usable while catalog loads.
    const uniqueCategories = useMemo(() => {
      const normalizeCat = (cat: string) =>
        String(cat).toLowerCase().replace(/_/g, '-').replace(/\s+/g, '-').trim();
      const enumValues = Object.values(CategoryEnum) as string[];
      const resolveEnum = (cat: string): string => {
        const normalized = normalizeCat(cat);
        if (enumValues.includes(cat)) return cat;
        return enumValues.find(enumVal => normalizeCat(enumVal) === normalized) || cat;
      };

      const fromPublished = new Set<string>();
      for (const v of vehicles || []) {
        if (!v?.category) continue;
        if (v.status && v.status !== 'published') continue;
        fromPublished.add(resolveEnum(String(v.category)));
      }

      if (fromPublished.size > 0) {
        return Array.from(fromPublished).sort();
      }

      if (vehicleData && !isLoadingVehicleData) {
        return Object.keys(vehicleData).map(resolveEnum).sort();
      }

      return enumValues;
    }, [vehicles, vehicleData, isLoadingVehicleData]);

    // Get makes from admin database vehicle data, filtered by selected category
    const uniqueMakes = useMemo(() => {
      if (vehicleData && !isLoadingVehicleData) {
        // Get makes from admin database
        const makesFromDb = new Set<string>();

        // If a category filter is active, only get makes from that category
        if (categoryFilter !== 'ALL' && categoryFilter) {
          const normalizedCategory = String(categoryFilter)
            .toLowerCase()
            .replace(/_/g, '-')
            .replace(/\s+/g, '-')
            .trim();
          // Find matching category key in vehicleData
          const categoryEntry = Object.entries(vehicleData).find(([key]) => {
            const normalizedKey = String(key)
              .toLowerCase()
              .replace(/_/g, '-')
              .replace(/\s+/g, '-')
              .trim();
            return normalizedKey === normalizedCategory;
          });

          if (categoryEntry) {
            const [, categoryData] = categoryEntry;
            categoryData.forEach((make: VehicleMake) => {
              makesFromDb.add(make.name);
            });
          }
        } else {
          // No category filter - show all makes from all categories
          Object.values(vehicleData).forEach((categoryData: VehicleMake[]) => {
            categoryData.forEach((make: VehicleMake) => {
              makesFromDb.add(make.name);
            });
          });
        }
        return Array.from(makesFromDb).sort();
      }
      // Fallback to vehicle makes - filter by category if active
      const filteredVehicles =
        categoryFilter !== 'ALL' && categoryFilter
          ? (vehicles || []).filter(v => {
              if (!v.category) return false;
              const vehicleCategory = String(v.category)
                .toLowerCase()
                .replace(/_/g, '-')
                .replace(/\s+/g, '-')
                .trim();
              const filterCategory = String(categoryFilter)
                .toLowerCase()
                .replace(/_/g, '-')
                .replace(/\s+/g, '-')
                .trim();
              return vehicleCategory === filterCategory;
            })
          : vehicles || [];
      return [...new Set(filteredVehicles.map(v => v.make))].sort();
    }, [vehicleData, isLoadingVehicleData, vehicles, categoryFilter]);

    // Get makes for mobile temp filters, filtered by selected category
    const tempUniqueMakes = useMemo(() => {
      if (vehicleData && !isLoadingVehicleData) {
        // Get makes from admin database
        const makesFromDb = new Set<string>();

        // If a category filter is active, only get makes from that category
        if (tempFilters.categoryFilter !== 'ALL' && tempFilters.categoryFilter) {
          const normalizedCategory = String(tempFilters.categoryFilter)
            .toLowerCase()
            .replace(/_/g, '-')
            .replace(/\s+/g, '-')
            .trim();
          // Find matching category key in vehicleData
          const categoryEntry = Object.entries(vehicleData).find(([key]) => {
            const normalizedKey = String(key)
              .toLowerCase()
              .replace(/_/g, '-')
              .replace(/\s+/g, '-')
              .trim();
            return normalizedKey === normalizedCategory;
          });

          if (categoryEntry) {
            const [, categoryData] = categoryEntry;
            categoryData.forEach((make: VehicleMake) => {
              makesFromDb.add(make.name);
            });
          }
        } else {
          // No category filter - show all makes from all categories
          Object.values(vehicleData).forEach((categoryData: VehicleMake[]) => {
            categoryData.forEach((make: VehicleMake) => {
              makesFromDb.add(make.name);
            });
          });
        }
        return Array.from(makesFromDb).sort();
      }
      // Fallback to vehicle makes - filter by category if active
      const filteredVehicles =
        tempFilters.categoryFilter !== 'ALL' && tempFilters.categoryFilter
          ? (vehicles || []).filter(v => {
              if (!v.category) return false;
              const vehicleCategory = String(v.category)
                .toLowerCase()
                .replace(/_/g, '-')
                .replace(/\s+/g, '-')
                .trim();
              const filterCategory = String(tempFilters.categoryFilter)
                .toLowerCase()
                .replace(/_/g, '-')
                .replace(/\s+/g, '-')
                .trim();
              return vehicleCategory === filterCategory;
            })
          : vehicles || [];
      return [...new Set(filteredVehicles.map(v => v.make))].sort();
    }, [vehicleData, isLoadingVehicleData, vehicles, tempFilters.categoryFilter]);

    const availableModels = useMemo(() => {
      if (!makeFilter) return [];

      if (vehicleData && !isLoadingVehicleData) {
        // Get models from admin database, filtered by category if active
        const modelsFromDb = new Set<string>();

        if (categoryFilter !== 'ALL' && categoryFilter) {
          // Filter by category
          const normalizedCategory = String(categoryFilter)
            .toLowerCase()
            .replace(/_/g, '-')
            .replace(/\s+/g, '-')
            .trim();
          const categoryEntry = Object.entries(vehicleData).find(([key]) => {
            const normalizedKey = String(key)
              .toLowerCase()
              .replace(/_/g, '-')
              .replace(/\s+/g, '-')
              .trim();
            return normalizedKey === normalizedCategory;
          });

          if (categoryEntry) {
            const [, categoryData] = categoryEntry;
            categoryData.forEach((make: VehicleMake) => {
              if (make.name === makeFilter) {
                make.models.forEach((model: VehicleModel) => {
                  modelsFromDb.add(model.name);
                });
              }
            });
          }
        } else {
          // No category filter - show all models for the make across all categories
          Object.values(vehicleData).forEach((categoryData: VehicleMake[]) => {
            categoryData.forEach((make: VehicleMake) => {
              if (make.name === makeFilter) {
                make.models.forEach((model: VehicleModel) => {
                  modelsFromDb.add(model.name);
                });
              }
            });
          });
        }
        return Array.from(modelsFromDb).sort();
      }

      // Fallback to vehicle models - filter by category if active
      let filteredVehicles = (vehicles || []).filter(v => v.make === makeFilter);
      if (categoryFilter !== 'ALL' && categoryFilter) {
        filteredVehicles = filteredVehicles.filter(v => {
          if (!v.category) return false;
          const vehicleCategory = String(v.category)
            .toLowerCase()
            .replace(/_/g, '-')
            .replace(/\s+/g, '-')
            .trim();
          const filterCategory = String(categoryFilter)
            .toLowerCase()
            .replace(/_/g, '-')
            .replace(/\s+/g, '-')
            .trim();
          return vehicleCategory === filterCategory;
        });
      }
      return [...new Set(filteredVehicles.map(v => v.model))].sort();
    }, [makeFilter, vehicleData, isLoadingVehicleData, vehicles, categoryFilter]);
    const tempAvailableModels = useMemo(() => {
      if (!tempFilters.makeFilter) return [];

      if (vehicleData && !isLoadingVehicleData) {
        // Get models from admin database, filtered by category if active
        const modelsFromDb = new Set<string>();

        if (tempFilters.categoryFilter !== 'ALL' && tempFilters.categoryFilter) {
          // Filter by category
          const normalizedCategory = String(tempFilters.categoryFilter)
            .toLowerCase()
            .replace(/_/g, '-')
            .replace(/\s+/g, '-')
            .trim();
          const categoryEntry = Object.entries(vehicleData).find(([key]) => {
            const normalizedKey = String(key)
              .toLowerCase()
              .replace(/_/g, '-')
              .replace(/\s+/g, '-')
              .trim();
            return normalizedKey === normalizedCategory;
          });

          if (categoryEntry) {
            const [, categoryData] = categoryEntry;
            categoryData.forEach((make: VehicleMake) => {
              if (make.name === tempFilters.makeFilter) {
                make.models.forEach((model: VehicleModel) => {
                  modelsFromDb.add(model.name);
                });
              }
            });
          }
        } else {
          // No category filter - show all models for the make across all categories
          Object.values(vehicleData).forEach((categoryData: VehicleMake[]) => {
            categoryData.forEach((make: VehicleMake) => {
              if (make.name === tempFilters.makeFilter) {
                make.models.forEach((model: VehicleModel) => {
                  modelsFromDb.add(model.name);
                });
              }
            });
          });
        }
        return Array.from(modelsFromDb).sort();
      }

      // Fallback to vehicle models - filter by category if active
      let filteredVehicles = (vehicles || []).filter(v => v.make === tempFilters.makeFilter);
      if (tempFilters.categoryFilter !== 'ALL' && tempFilters.categoryFilter) {
        filteredVehicles = filteredVehicles.filter(v => {
          if (!v.category) return false;
          const vehicleCategory = String(v.category)
            .toLowerCase()
            .replace(/_/g, '-')
            .replace(/\s+/g, '-')
            .trim();
          const filterCategory = String(tempFilters.categoryFilter)
            .toLowerCase()
            .replace(/_/g, '-')
            .replace(/\s+/g, '-')
            .trim();
          return vehicleCategory === filterCategory;
        });
      }
      return [...new Set(filteredVehicles.map(v => v.model))].sort();
    }, [
      tempFilters.makeFilter,
      tempFilters.categoryFilter,
      vehicleData,
      isLoadingVehicleData,
      vehicles,
    ]);

    // Filter years, colors, and fuel types based on selected category and make/model
    const uniqueYears = useMemo(() => {
      let filteredVehicles = vehicles || [];

      // Filter by category if active
      if (categoryFilter !== 'ALL' && categoryFilter) {
        filteredVehicles = filteredVehicles.filter(v => {
          if (!v.category) return false;
          const vehicleCategory = String(v.category)
            .toLowerCase()
            .replace(/_/g, '-')
            .replace(/\s+/g, '-')
            .trim();
          const filterCategory = String(categoryFilter)
            .toLowerCase()
            .replace(/_/g, '-')
            .replace(/\s+/g, '-')
            .trim();
          return vehicleCategory === filterCategory;
        });
      }

      // Filter by make if active
      if (makeFilter && makeFilter.trim() !== '') {
        filteredVehicles = filteredVehicles.filter(
          v => v.make?.toLowerCase().trim() === makeFilter.toLowerCase().trim()
        );
      }

      // Filter by model if active
      if (modelFilter && modelFilter.trim() !== '') {
        filteredVehicles = filteredVehicles.filter(
          v => v.model?.toLowerCase().trim() === modelFilter.toLowerCase().trim()
        );
      }

      return [...new Set(filteredVehicles.map(v => v.year))].sort((a, b) => Number(b) - Number(a));
    }, [vehicles, categoryFilter, makeFilter, modelFilter]);

    // Filter fuel types based on selected category and make/model
    const uniqueFuelTypes = useMemo(() => {
      let filteredVehicles = vehicles || [];

      // Filter by category if active
      if (categoryFilter !== 'ALL' && categoryFilter) {
        filteredVehicles = filteredVehicles.filter(v => {
          if (!v.category) return false;
          const vehicleCategory = String(v.category)
            .toLowerCase()
            .replace(/_/g, '-')
            .replace(/\s+/g, '-')
            .trim();
          const filterCategory = String(categoryFilter)
            .toLowerCase()
            .replace(/_/g, '-')
            .replace(/\s+/g, '-')
            .trim();
          return vehicleCategory === filterCategory;
        });
      }

      // Filter by make if active
      if (makeFilter && makeFilter.trim() !== '') {
        filteredVehicles = filteredVehicles.filter(
          v => v.make?.toLowerCase().trim() === makeFilter.toLowerCase().trim()
        );
      }

      // Filter by model if active
      if (modelFilter && modelFilter.trim() !== '') {
        filteredVehicles = filteredVehicles.filter(
          v => v.model?.toLowerCase().trim() === modelFilter.toLowerCase().trim()
        );
      }

      return [...new Set(filteredVehicles.map(v => v.fuelType).filter(Boolean))].sort();
    }, [vehicles, categoryFilter, makeFilter, modelFilter]);

    const uniqueTransmissions = useMemo(() => {
      let filteredVehicles = vehicles || [];
      if (categoryFilter !== 'ALL' && categoryFilter) {
        filteredVehicles = filteredVehicles.filter(v => {
          if (!v.category) return false;
          const vehicleCategory = String(v.category)
            .toLowerCase()
            .replace(/_/g, '-')
            .replace(/\s+/g, '-')
            .trim();
          const filterCategory = String(categoryFilter)
            .toLowerCase()
            .replace(/_/g, '-')
            .replace(/\s+/g, '-')
            .trim();
          return vehicleCategory === filterCategory;
        });
      }
      if (makeFilter && makeFilter.trim() !== '') {
        filteredVehicles = filteredVehicles.filter(
          v => v.make?.toLowerCase().trim() === makeFilter.toLowerCase().trim()
        );
      }
      if (modelFilter && modelFilter.trim() !== '') {
        filteredVehicles = filteredVehicles.filter(
          v => v.model?.toLowerCase().trim() === modelFilter.toLowerCase().trim()
        );
      }
      return [...new Set(filteredVehicles.map(v => v.transmission).filter(Boolean))].sort();
    }, [vehicles, categoryFilter, makeFilter, modelFilter]);

    const uniqueStates = useMemo(() => indianStates, [indianStates]);

    // Temp versions for mobile filters
    const tempUniqueYears = useMemo(() => {
      let filteredVehicles = vehicles || [];

      // Filter by category if active
      if (tempFilters.categoryFilter !== 'ALL' && tempFilters.categoryFilter) {
        filteredVehicles = filteredVehicles.filter(v => {
          if (!v.category) return false;
          const vehicleCategory = String(v.category)
            .toLowerCase()
            .replace(/_/g, '-')
            .replace(/\s+/g, '-')
            .trim();
          const filterCategory = String(tempFilters.categoryFilter)
            .toLowerCase()
            .replace(/_/g, '-')
            .replace(/\s+/g, '-')
            .trim();
          return vehicleCategory === filterCategory;
        });
      }

      // Filter by make if active
      if (tempFilters.makeFilter && tempFilters.makeFilter.trim() !== '') {
        filteredVehicles = filteredVehicles.filter(
          v => v.make?.toLowerCase().trim() === tempFilters.makeFilter.toLowerCase().trim()
        );
      }

      // Filter by model if active
      if (tempFilters.modelFilter && tempFilters.modelFilter.trim() !== '') {
        filteredVehicles = filteredVehicles.filter(
          v => v.model?.toLowerCase().trim() === tempFilters.modelFilter.toLowerCase().trim()
        );
      }

      return [...new Set(filteredVehicles.map(v => v.year))].sort((a, b) => Number(b) - Number(a));
    }, [vehicles, tempFilters.categoryFilter, tempFilters.makeFilter, tempFilters.modelFilter]);

    const tempUniqueFuelTypes = useMemo(() => {
      let filteredVehicles = vehicles || [];

      // Filter by category if active
      if (tempFilters.categoryFilter !== 'ALL' && tempFilters.categoryFilter) {
        filteredVehicles = filteredVehicles.filter(v => {
          if (!v.category) return false;
          const vehicleCategory = String(v.category)
            .toLowerCase()
            .replace(/_/g, '-')
            .replace(/\s+/g, '-')
            .trim();
          const filterCategory = String(tempFilters.categoryFilter)
            .toLowerCase()
            .replace(/_/g, '-')
            .replace(/\s+/g, '-')
            .trim();
          return vehicleCategory === filterCategory;
        });
      }

      // Filter by make if active
      if (tempFilters.makeFilter && tempFilters.makeFilter.trim() !== '') {
        filteredVehicles = filteredVehicles.filter(
          v => v.make?.toLowerCase().trim() === tempFilters.makeFilter.toLowerCase().trim()
        );
      }

      // Filter by model if active
      if (tempFilters.modelFilter && tempFilters.modelFilter.trim() !== '') {
        filteredVehicles = filteredVehicles.filter(
          v => v.model?.toLowerCase().trim() === tempFilters.modelFilter.toLowerCase().trim()
        );
      }

      return [...new Set(filteredVehicles.map(v => v.fuelType).filter(Boolean))].sort();
    }, [vehicles, tempFilters.categoryFilter, tempFilters.makeFilter, tempFilters.modelFilter]);

    const tempUniqueTransmissions = useMemo(() => {
      let filteredVehicles = vehicles || [];
      if (tempFilters.categoryFilter !== 'ALL' && tempFilters.categoryFilter) {
        filteredVehicles = filteredVehicles.filter(v => {
          if (!v.category) return false;
          const vehicleCategory = String(v.category)
            .toLowerCase()
            .replace(/_/g, '-')
            .replace(/\s+/g, '-')
            .trim();
          const filterCategory = String(tempFilters.categoryFilter)
            .toLowerCase()
            .replace(/_/g, '-')
            .replace(/\s+/g, '-')
            .trim();
          return vehicleCategory === filterCategory;
        });
      }
      if (tempFilters.makeFilter && tempFilters.makeFilter.trim() !== '') {
        filteredVehicles = filteredVehicles.filter(
          v => v.make?.toLowerCase().trim() === tempFilters.makeFilter.toLowerCase().trim()
        );
      }
      if (tempFilters.modelFilter && tempFilters.modelFilter.trim() !== '') {
        filteredVehicles = filteredVehicles.filter(
          v => v.model?.toLowerCase().trim() === tempFilters.modelFilter.toLowerCase().trim()
        );
      }
      return [...new Set(filteredVehicles.map(v => v.transmission).filter(Boolean))].sort();
    }, [vehicles, tempFilters.categoryFilter, tempFilters.makeFilter, tempFilters.modelFilter]);

    useEffect(() => {
      if (!initialSearchQuery?.trim()) return;
      setSearchQuery(initialSearchQuery);
    }, [initialSearchQuery]);

    // Deep-linked structured filters: apply directly via setters so chip
    // Budget / brand / fuel chips use URL-encoded filters (no external AI dependency).
    //
    // The dependency key is a stable JSON serialization of the payload so a
    // new object reference with the same values doesn't re-trigger.
    const initialFiltersKey = initialFilters ? JSON.stringify(initialFilters) : '';
    useEffect(() => {
      if (!initialFilters) return;
      const hasAny =
        initialFilters.make ||
        initialFilters.model ||
        initialFilters.category ||
        initialFilters.fuelType ||
        initialFilters.transmission ||
        initialFilters.location ||
        initialFilters.minPrice != null ||
        initialFilters.maxPrice != null ||
        initialFilters.minYear != null ||
        initialFilters.maxYear != null ||
        initialFilters.year != null ||
        initialFilters.minMileage != null ||
        initialFilters.maxMileage != null ||
        initialFilters.ownership;
      if (!hasAny) return;

      if (initialFilters.category != null && String(initialFilters.category).trim() !== '') {
        const cat = String(initialFilters.category).trim();
        setCategoryFilter(cat.toUpperCase() === 'ALL' ? 'ALL' : (cat as VehicleCategory));
      }
      if (initialFilters.make != null) {
        setMakeFilter(initialFilters.make);
      }
      if (initialFilters.model != null) {
        setModelFilter(initialFilters.model);
      }
      if (initialFilters.minPrice != null || initialFilters.maxPrice != null) {
        setSelectedPriceBuckets([]);
        setPriceRange({
          min: initialFilters.minPrice != null ? initialFilters.minPrice : MIN_PRICE,
          max: initialFilters.maxPrice != null ? initialFilters.maxPrice : MAX_PRICE,
        });
      }
      if (initialFilters.minMileage != null || initialFilters.maxMileage != null) {
        setMileageRange({
          min: initialFilters.minMileage != null ? initialFilters.minMileage : MIN_MILEAGE,
          max: initialFilters.maxMileage != null ? initialFilters.maxMileage : MAX_MILEAGE,
        });
      }
      if (initialFilters.fuelType) {
        setFuelTypeFilter(initialFilters.fuelType);
      }
      if (initialFilters.transmission) {
        setTransmissionFilter(initialFilters.transmission);
      }
      if (initialFilters.ownership) {
        setOwnershipFilter(initialFilters.ownership as OwnershipFilterValue);
      }
      if (initialFilters.location) {
        const loc = String(initialFilters.location).trim();
        if (loc) {
          setStateFilter(loc);
          setIsStateFilterUserSet(true);
        }
      }
      if (initialFilters.year != null && Number.isFinite(initialFilters.year)) {
        setYearFilter(String(Math.round(initialFilters.year)));
        setYearBounds({ min: null, max: null });
      } else if (initialFilters.minYear != null || initialFilters.maxYear != null) {
        setYearFilter('0');
        setYearBounds({
          min:
            initialFilters.minYear != null && Number.isFinite(initialFilters.minYear)
              ? Math.round(initialFilters.minYear)
              : null,
          max:
            initialFilters.maxYear != null && Number.isFinite(initialFilters.maxYear)
              ? Math.round(initialFilters.maxYear)
              : null,
        });
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [initialFiltersKey]);

    // When a chip sent a short make like "Maruti" but the catalog stores the
    // canonical name "Maruti Suzuki", swap to the canonical value so the filter
    // dropdown shows the right selection (and downstream logic behaves
    // consistently). No-op if already exact or nothing loaded.
    useEffect(() => {
      if (!makeFilter) return;
      if (!uniqueMakes || uniqueMakes.length === 0) return;
      const canonical = resolveMakeFromList(makeFilter, uniqueMakes);
      if (canonical && canonical !== makeFilter) {
        setMakeFilter(canonical);
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [makeFilter, uniqueMakes]);

    // Keep sidebar category in sync with global nav defaults — but never clobber
    // a *real* category deep-link. `category=ALL` (or omitting category) means
    // clear: Home brand/budget chips rely on this so make/price aren't ANDed
    // with a leftover Home category.
    //
    // When the URL carries make/model/etc without a category, force ALL only
    // when that URL payload changes — not when `initialCategory` later moves
    // because the buyer picked a category in the sidebar (that would wipe their
    // pick while leaving parent `selectedCategory` set, so the catalog refetch
    // and the client filter disagree).
    useEffect(() => {
      if (initialFilters) return;
      setCategoryFilter(initialCategory);
    }, [initialCategory, initialFilters]);

    useEffect(() => {
      if (!initialFilters) return;
      const urlCatRaw = initialFilters.category;
      const urlCat = urlCatRaw != null ? String(urlCatRaw).trim() : '';
      const urlCatIsReal = urlCat !== '' && urlCat.toUpperCase() !== 'ALL';
      const hasUrlStructured =
        Boolean(initialFilters.make) ||
        Boolean(initialFilters.model) ||
        urlCatIsReal ||
        Boolean(initialFilters.fuelType) ||
        Boolean(initialFilters.transmission) ||
        Boolean(initialFilters.location) ||
        initialFilters.minPrice != null ||
        initialFilters.maxPrice != null ||
        initialFilters.minYear != null ||
        initialFilters.maxYear != null ||
        initialFilters.year != null ||
        initialFilters.minMileage != null ||
        initialFilters.maxMileage != null ||
        Boolean(initialFilters.ownership);
      if (!hasUrlStructured) {
        setCategoryFilter(initialCategory);
        return;
      }
      if (urlCatIsReal) return;
      setCategoryFilter('ALL');
      // eslint-disable-next-line react-hooks/exhaustive-deps -- only when URL filter payload changes
    }, [initialFiltersKey]);

    // Load location and fuel data when component mounts
    useEffect(() => {
      const loadLocationData = async () => {
        try {
          const { loadLocationData: loadLoc } = await import('../utils/dataLoaders');
          const locationData = await loadLoc();
          const { INDIAN_STATES } = await locationData;

          setIndianStates(INDIAN_STATES);

          // Set initial state filter based on user location (but don't count it as user-set)
          if (userLocation) {
            const state = INDIAN_STATES.find(
              s =>
                s.name.toLowerCase().includes(userLocation.toLowerCase()) ||
                userLocation.toLowerCase().includes(s.name.toLowerCase())
            );
            if (state) {
              setStateFilter(state.code);
              setIsStateFilterUserSet(false); // Mark as auto-set, not user-set
            }
          }
        } catch (error) {
          if (process.env.NODE_ENV === 'development') {
            logError('Failed to load location data:', error);
          }
        }
      };
      loadLocationData();
    }, [userLocation]);

    // Update state filter when user location changes (but don't count it as user-set)
    useEffect(() => {
      if (userLocation && indianStates.length > 0) {
        const state = indianStates.find(
          s =>
            s.name.toLowerCase().includes(userLocation.toLowerCase()) ||
            userLocation.toLowerCase().includes(s.name.toLowerCase())
        );
        if (state && !isStateFilterUserSet) {
          // Only auto-set if user hasn't explicitly set it
          setStateFilter(state.code);
        }
      }
    }, [userLocation, indianStates, isStateFilterUserSet]);

    // Sync selectedCity with state filter - when city is selected, update state filter
    useEffect(() => {
      if (!selectedCity || !onCityChange) return; // Only sync if props are provided

      if (selectedCity.trim() !== '' && indianStates.length > 0) {
        // Import city mapping utility
        import('../utils/cityMapping').then(({ getStateCodeForCity }) => {
          import('../constants/location.js').then(({ CITIES_BY_STATE }) => {
            const stateCode = getStateCodeForCity(selectedCity, CITIES_BY_STATE);
            if (stateCode && stateCode !== stateFilter) {
              if (process.env.NODE_ENV === 'development') {
                logInfo(
                  '🔵 VehicleList: Updating state filter to',
                  stateCode,
                  'for city',
                  selectedCity
                );
              }
              setStateFilter(stateCode);
              setIsStateFilterUserSet(true); // Mark as user-set since it came from city selection
            }
          });
        });
      } else if (selectedCity.trim() === '') {
        // If city is cleared, also clear state filter if it was set from city
        // We'll clear it if it was user-set (likely came from city selection)
        if (isStateFilterUserSet && stateFilter) {
          if (process.env.NODE_ENV === 'development') {
            logInfo('🔵 VehicleList: Clearing state filter because city was cleared');
          }
          setStateFilter('');
          setIsStateFilterUserSet(false);
        }
      }
    }, [selectedCity, onCityChange, indianStates, stateFilter, isStateFilterUserSet]); // Include all dependencies to avoid stale closures

    // Sync state filter changes back to city (clear city when state changes manually)
    const prevStateFilterRef = useRef(stateFilter);
    useEffect(() => {
      if (!onCityChange || !selectedCity) return; // Only sync if props are provided

      // Only sync if state filter was manually changed (not from city selection)
      if (prevStateFilterRef.current !== stateFilter && isStateFilterUserSet) {
        // Check if the current city matches the new state
        import('../utils/cityMapping').then(({ getStateCodeForCity }) => {
          import('../constants/location.js').then(({ CITIES_BY_STATE }) => {
            const cityStateCode = getStateCodeForCity(selectedCity, CITIES_BY_STATE);
            if (cityStateCode !== stateFilter) {
              // City doesn't match the selected state, clear city
              if (process.env.NODE_ENV === 'development') {
                logInfo(
                  '🔵 VehicleList: Clearing city because state filter changed to',
                  stateFilter
                );
              }
              onCityChange('');
            }
          });
        });
      }
      prevStateFilterRef.current = stateFilter;
    }, [stateFilter, isStateFilterUserSet, selectedCity, onCityChange]);

    useEffect(() => {
      const body = document.body;
      if (!body) return;
      // Lock page scroll while the mobile filter sheet is open. Clear the inline
      // style on close — never set 'auto'. Inline overflow:auto makes <body> its
      // own scrollport and stacks a second scrollbar next to the document's.
      body.style.overflow = isFilterModalOpen ? 'hidden' : '';
      return () => {
        body.style.overflow = '';
      };
    }, [isFilterModalOpen]);

    // Mobile Modal Filter Logic
    const handleOpenFilterModal = (section?: MobileFilterCategoryId) => {
      setInitialStateFilter(stateFilter);
      setInitialIsStateFilterUserSet(isStateFilterUserSet);
      setTempFilters({
        categoryFilter,
        makeFilter,
        modelFilter,
        priceRange,
        mileageRange,
        fuelTypeFilter,
        transmissionFilter,
        ownershipFilter,
        selectedPriceBuckets: [...selectedPriceBuckets],
        yearFilter,
        yearMin: yearBounds.min,
        yearMax: yearBounds.max,
        stateFilter,
      });
      if (section) setMobileFilterCategory(section);
      setIsFilterModalOpen(true);
    };

    const handleCloseFilterModal = () => {
      setIsFilterModalOpen(false);
    };

    const handleApplyFilters = () => {
      try {
        // Get available options for the selected category/make/model
        const categoryForValidation = tempFilters.categoryFilter;
        const makeForValidation = tempFilters.makeFilter?.trim() || '';
        const modelForValidation = tempFilters.modelFilter?.trim() || '';

        // Validate fuel type - reset if not available for selected category/make/model
        let validFuelType = tempFilters.fuelTypeFilter?.trim() || '';
        if (validFuelType) {
          const tempFuelTypes = tempUniqueFuelTypes;
          if (!tempFuelTypes.includes(validFuelType)) {
            validFuelType = '';
          }
        }

        // Validate year - reset if not available for selected category/make/model
        let validYear = tempFilters.yearFilter || '0';
        if (validYear !== '0') {
          const tempYears = tempUniqueYears;
          if (!tempYears.includes(Number(validYear))) {
            validYear = '0';
          }
        }

        let validTransmission = tempFilters.transmissionFilter?.trim() || '';
        if (validTransmission && !tempUniqueTransmissions.includes(validTransmission)) {
          validTransmission = '';
        }

        // Batch all state updates together - use functional updates to ensure consistency
        setCategoryFilter(categoryForValidation);
        void onCategoryChange?.(categoryForValidation);
        setMakeFilter(makeForValidation);
        setModelFilter(modelForValidation);
        // Create new objects/arrays to ensure React detects the change
        setPriceRange({
          min: Number(tempFilters.priceRange.min),
          max: Number(tempFilters.priceRange.max),
        });
        setMileageRange({
          min: Number(tempFilters.mileageRange.min),
          max: Number(tempFilters.mileageRange.max),
        });
        setFuelTypeFilter(validFuelType);
        setTransmissionFilter(validTransmission);
        setOwnershipFilter(tempFilters.ownershipFilter || '');
        setSelectedPriceBuckets(
          Array.isArray(tempFilters.selectedPriceBuckets)
            ? [...tempFilters.selectedPriceBuckets]
            : []
        );
        setYearFilter(validYear);
        setYearBounds({ min: tempFilters.yearMin ?? null, max: tempFilters.yearMax ?? null });
        setStateFilter(tempFilters.stateFilter?.trim() || '');

        // Only mark state filter as user-set if it was actually changed in the modal
        const newStateFilter = tempFilters.stateFilter?.trim() || '';
        const stateFilterChanged = newStateFilter !== initialStateFilter;
        setIsStateFilterUserSet(
          stateFilterChanged
            ? !!(newStateFilter && newStateFilter !== '')
            : initialIsStateFilterUserSet
        );

        // If the user just cleared the state filter but a city is still selected,
        // clear the city too — otherwise the selectedCity -> stateFilter sync
        // effect immediately re-applies the state filter right after Apply runs,
        // which is why "Clear All" + "View All X Cars" appeared to do nothing.
        if (!newStateFilter && onCityChange && selectedCity?.trim()) {
          onCityChange('');
        }

        setCurrentPage(1); // Reset to first page when filters are applied

        // Close modal
        setIsFilterModalOpen(false);

        // Force scroll to top after a brief delay to ensure DOM updates
        requestAnimationFrame(() => {
          if (isMobileApp) {
            // Scroll to top of results
            const resultsContainer =
              document.querySelector('[data-testid="vehicle-results"]') ||
              document.querySelector('.vehicle-list-container') ||
              window;
            if (resultsContainer && 'scrollTo' in resultsContainer) {
              (resultsContainer as Element).scrollTo({ top: 0, behavior: 'smooth' });
            } else {
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }
          }
        });
      } catch (error) {
        logError('Error applying filters:', error);
        // Still close the modal even if there's an error
        setIsFilterModalOpen(false);
      }
    };

    const handleResetTempFilters = () => {
      setTempFilters({
        categoryFilter: initialCategory || 'ALL', // Reset to initial category, not always 'ALL'
        makeFilter: '',
        modelFilter: '',
        priceRange: { min: MIN_PRICE, max: MAX_PRICE },
        mileageRange: { min: MIN_MILEAGE, max: MAX_MILEAGE },
        fuelTypeFilter: '',
        transmissionFilter: '',
        ownershipFilter: '',
        selectedPriceBuckets: [],
        yearFilter: '0',
        yearMin: null,
        yearMax: null,
        stateFilter: '',
      });
      // Also clear the city if one is selected, otherwise the city -> state
      // sync effect would immediately re-apply a state filter the moment the
      // user hits "View All X Cars". Matches desktop handleResetFilters.
      if (onCityChange && selectedCity?.trim()) {
        onCityChange('');
      }
      // Mark the (now-empty) state as no longer user-set so the initial-
      // user-set snapshot taken when the modal opened does not sneak back in
      // on Apply.
      setInitialStateFilter('');
      setInitialIsStateFilterUserSet(false);
    };

    const handleSearchQueryChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      setSearchQuery(e.target.value);
    };

    const handleResetFilters = () => {
      setSearchQuery('');
      setCategoryFilter(initialCategory || 'ALL'); // Reset to initial category, not always 'ALL'
      setMakeFilter('');
      setModelFilter('');
      setPriceRange({ min: MIN_PRICE, max: MAX_PRICE });
      setYearFilter('0');
      setStateFilter('');
      setIsStateFilterUserSet(false); // Reset user-set flag
      setSortOrder('YEAR_DESC');
      onClearCompare();
      setCurrentPage(1);
      setMileageRange({ min: MIN_MILEAGE, max: MAX_MILEAGE });
      setFuelTypeFilter('');
      setTransmissionFilter('');
      setOwnershipFilter('');
      setTrustFilter('');
      setSelectedPriceBuckets([]);
      setYearBounds({ min: null, max: null });

      // If filters were entered from a city route (Buy Cars dropdown), clear city too.
      // Otherwise the city->state sync effect will immediately re-apply state filter.
      if (onCityChange && selectedCity?.trim()) {
        onCityChange('');
      }
    };

    const handleSaveSearch = () => {
      if (!currentUser) {
        addToast(t('listings.loginToSaveSearch'), 'error');
        return;
      }

      const searchName = prompt(t('listings.saveSearchPrompt'));
      if (!searchName) return;

      const filters: SearchFilters = {
        category: categoryFilter !== 'ALL' ? categoryFilter : undefined,
        make: makeFilter || undefined,
        model: modelFilter || undefined,
        minPrice: priceRange.min !== MIN_PRICE ? priceRange.min : undefined,
        maxPrice: priceRange.max !== MAX_PRICE ? priceRange.max : undefined,
        minMileage: mileageRange.min !== MIN_MILEAGE ? mileageRange.min : undefined,
        maxMileage: mileageRange.max !== MAX_MILEAGE ? mileageRange.max : undefined,
        fuelType: fuelTypeFilter || undefined,
        transmission: transmissionFilter?.trim() || undefined,
        ownership: ownershipFilter || undefined,
        year: yearFilter !== '0' ? parseInt(yearFilter, 10) : undefined,
        minYear: yearFilter === '0' && yearBounds.min != null ? yearBounds.min : undefined,
        maxYear: yearFilter === '0' && yearBounds.max != null ? yearBounds.max : undefined,
        location: stateFilter || undefined,
      };

      try {
        const savedSearch = saveBuyerSearch(currentUser.email, {
          userId: currentUser.email,
          name: searchName,
          filters,
          emailAlerts: true,
          smsAlerts: false,
          notificationFrequency: 'instant',
        });
        if (onSaveSearch) {
          onSaveSearch(savedSearch);
        }
        addToast(t('listings.saveSearchSuccess'), 'success');
      } catch (error) {
        if (process.env.NODE_ENV === 'development') {
          logError('Error saving search:', error);
        }
        addToast(t('listings.saveSearchFailed'), 'error');
      }
    };

    // Reset page to 1 when filters change
    useEffect(() => {
      setCurrentPage(1);
    }, [
      categoryFilter,
      makeFilter,
      modelFilter,
      priceRange,
      mileageRange,
      fuelTypeFilter,
      transmissionFilter,
      ownershipFilter,
      trustFilter,
      selectedPriceBuckets,
      yearFilter,
      yearBounds,
      stateFilter,
      sortOrder,
      searchQuery,
    ]);

    const processedVehicles = useMemo(() => {
      const sourceVehicles = isWishlistMode
        ? vehicles.filter(v => wishlist.includes(v.id))
        : vehicles;

      if (sourceVehicles.length === 0) return [];

      const snap: VehicleListFilterSnapshot = {
        categoryFilter,
        makeFilter,
        modelFilter,
        priceRange,
        selectedPriceBuckets,
        mileageRange,
        fuelTypeFilter,
        yearFilter,
        stateFilter,
        isStateFilterUserSet,
        selectedCity,
        transmissionFilter,
        ownershipFilter,
        trustFilter,
        yearBounds,
      };

      const filtered = sourceVehicles.filter(vehicle =>
        matchesVehicleFilters(vehicle, snap, searchQuery)
      );

      if (process.env.NODE_ENV === 'development') {
        logInfo('Filter Results:', {
          totalVehicles: sourceVehicles.length,
          filteredCount: filtered.length,
          activeFilters: {
            category: categoryFilter,
            make: makeFilter,
            model: modelFilter,
            priceRange,
            selectedPriceBuckets,
            mileageRange,
            fuelType: fuelTypeFilter,
            transmission: transmissionFilter,
            ownership: ownershipFilter,
            year: yearFilter,
            state: stateFilter,
          },
        });
      }

      return [...filtered].sort((a, b) => compareVehiclesForListingSort(a, b, sortOrder));
    }, [
      vehicles,
      categoryFilter,
      makeFilter,
      modelFilter,
      priceRange,
      selectedPriceBuckets,
      mileageRange,
      fuelTypeFilter,
      transmissionFilter,
      ownershipFilter,
      trustFilter,
      yearFilter,
      yearBounds,
      sortOrder,
      isWishlistMode,
      wishlist,
      stateFilter,
      isStateFilterUserSet,
      selectedCity,
      searchQuery,
    ]);

    const searchTrackingInitializedRef = useRef(false);
    useEffect(() => {
      const trimmed = searchQuery.trim();
      if (!searchTrackingInitializedRef.current) {
        searchTrackingInitializedRef.current = true;
        if (!trimmed && categoryFilter === 'ALL' && !selectedCity) return;
      }
      const timer = setTimeout(() => {
        if (trimmed) {
          trackSearch(trimmed);
        }
        trackEvent('search_executed', {
          query_len: trimmed.length,
          category: String(categoryFilter),
          city: String(selectedCity || ''),
          result_count: processedVehicles.length,
        });
      }, 500);
      return () => clearTimeout(timer);
    }, [searchQuery, categoryFilter, selectedCity, processedVehicles.length]);

    const committedFilterCategoryMap = useMemo(
      () =>
        getMobileFilterCategoryActiveMap({
          categoryFilter,
          makeFilter,
          modelFilter,
          priceRange,
          mileageRange,
          fuelTypeFilter,
          transmissionFilter,
          ownershipFilter,
          selectedPriceBuckets,
          yearFilter,
          yearMin: yearBounds.min,
          yearMax: yearBounds.max,
          stateFilter,
          isStateFilterUserSet,
        }),
      [
        categoryFilter,
        makeFilter,
        modelFilter,
        priceRange,
        mileageRange,
        fuelTypeFilter,
        transmissionFilter,
        ownershipFilter,
        selectedPriceBuckets,
        yearFilter,
        yearBounds,
        stateFilter,
        isStateFilterUserSet,
      ]
    );

    const tempFilterCategoryMap = useMemo(
      () =>
        getMobileFilterCategoryActiveMap({
          categoryFilter: tempFilters.categoryFilter,
          makeFilter: tempFilters.makeFilter,
          modelFilter: tempFilters.modelFilter,
          priceRange: tempFilters.priceRange,
          mileageRange: tempFilters.mileageRange,
          fuelTypeFilter: tempFilters.fuelTypeFilter,
          transmissionFilter: tempFilters.transmissionFilter,
          ownershipFilter: tempFilters.ownershipFilter,
          selectedPriceBuckets: tempFilters.selectedPriceBuckets,
          yearFilter: tempFilters.yearFilter,
          yearMin: tempFilters.yearMin,
          yearMax: tempFilters.yearMax,
          stateFilter: tempFilters.stateFilter,
          isStateFilterUserSet:
            tempFilters.stateFilter === stateFilter
              ? isStateFilterUserSet
              : tempFilters.stateFilter.trim() !== '',
        }),
      [tempFilters, stateFilter, isStateFilterUserSet]
    );

    const activeFilterCount = useMemo(() => {
      let count = 0;
      // Only count category filter if it's explicitly changed from the initial/default
      // For wishlist mode, don't count category filter as it's implicit
      if (!isWishlistMode) {
        const defaultCategory = initialCategory || 'ALL';
        if (categoryFilter !== 'ALL' && categoryFilter !== defaultCategory) {
          count++; // Only count if changed from default
        }
      }
      // Only count non-empty string filters
      if (makeFilter && makeFilter.trim() !== '') count++;
      if (modelFilter && modelFilter.trim() !== '') count++;
      if (selectedPriceBuckets.length > 0) {
        count++;
      } else if (priceRange.min !== MIN_PRICE || priceRange.max !== MAX_PRICE) {
        count++;
      }
      // Only count mileage range if it's been explicitly changed from defaults
      if (mileageRange.min !== MIN_MILEAGE || mileageRange.max !== MAX_MILEAGE) count++;
      if (fuelTypeFilter && fuelTypeFilter.trim() !== '') count++;
      if (transmissionFilter && transmissionFilter.trim() !== '') count++;
      if (ownershipFilter) count++;
      if (trustFilter) count++;
      if (yearFilter && yearFilter !== '0' && yearFilter.trim() !== '') count++;
      else if (yearBounds.min != null || yearBounds.max != null) count++;
      // Only count state filter if it was explicitly set by the user (not auto-set from location)
      if (stateFilter && stateFilter.trim() !== '' && isStateFilterUserSet) count++;
      return count;
    }, [
      categoryFilter,
      makeFilter,
      modelFilter,
      priceRange,
      selectedPriceBuckets,
      mileageRange,
      fuelTypeFilter,
      transmissionFilter,
      ownershipFilter,
      trustFilter,
      yearFilter,
      yearBounds,
      stateFilter,
      isWishlistMode,
      isStateFilterUserSet,
      initialCategory,
    ]);

    const mobileTempPreviewCount = useMemo(() => {
      const sourceVehicles = isWishlistMode
        ? vehicles.filter(v => wishlist.includes(v.id))
        : vehicles;
      if (sourceVehicles.length === 0) return 0;
      const previewStateUserSet =
        tempFilters.stateFilter === stateFilter
          ? isStateFilterUserSet
          : tempFilters.stateFilter.trim() !== '';
      const snap: VehicleListFilterSnapshot = {
        categoryFilter: tempFilters.categoryFilter,
        makeFilter: tempFilters.makeFilter,
        modelFilter: tempFilters.modelFilter,
        priceRange: tempFilters.priceRange,
        selectedPriceBuckets: tempFilters.selectedPriceBuckets,
        mileageRange: tempFilters.mileageRange,
        fuelTypeFilter: tempFilters.fuelTypeFilter,
        yearFilter: tempFilters.yearFilter,
        stateFilter: tempFilters.stateFilter,
        isStateFilterUserSet: previewStateUserSet,
        selectedCity,
        transmissionFilter: tempFilters.transmissionFilter,
        ownershipFilter: tempFilters.ownershipFilter,
        trustFilter,
        yearBounds: { min: tempFilters.yearMin ?? null, max: tempFilters.yearMax ?? null },
      };
      return sourceVehicles.filter(v => matchesVehicleFilters(v, snap, searchQuery)).length;
    }, [
      vehicles,
      isWishlistMode,
      wishlist,
      tempFilters,
      trustFilter,
      stateFilter,
      isStateFilterUserSet,
      selectedCity,
      searchQuery,
    ]);

    // Pagination with infinite scroll - show 12 vehicles per page
    const paginatedVehicles = useMemo(() => {
      const startIndex = 0;
      const endIndex = currentPage * BASE_ITEMS_PER_PAGE;
      return processedVehicles.slice(startIndex, endIndex);
    }, [processedVehicles, currentPage]);

    const dealLabelByVehicleId = useMemo(() => {
      const map = new Map<number, BuyerVisibleDealLabel>();
      if (paginatedVehicles.length === 0) return map;

      // Index published pool by make|model so each visible card scans a small group
      // instead of O(n × catalog) on every filter/page change.
      const byMakeModel = new Map<string, typeof vehicles>();
      for (const v of vehicles || []) {
        if (v.status && v.status !== 'published') continue;
        const key = `${v.make}|${v.model}`;
        let group = byMakeModel.get(key);
        if (!group) {
          group = [];
          byMakeModel.set(key, group);
        }
        group.push(v);
      }

      for (const v of paginatedVehicles) {
        const pool = byMakeModel.get(`${v.make}|${v.model}`) || [];
        const similar = findSimilarVehicles(v, pool);
        const analysis = analyzeVehiclePricing(v, similar);
        if (analysis.buyerVisibleLabel) {
          map.set(v.id, analysis.buyerVisibleLabel);
        }
      }
      return map;
    }, [vehicles, paginatedVehicles]);

    const totalPages = Math.max(1, Math.ceil(processedVehicles.length / BASE_ITEMS_PER_PAGE));
    const hasMoreLocal = currentPage < totalPages;
    const hasMore = hasMoreLocal || (!!onRequestMoreVehicles && serverHasMore);

    currentPageRef.current = currentPage;
    totalPagesRef.current = totalPages;
    hasMoreRef.current = hasMore;
    isLoadingMoreRef.current = isLoadingMore;

    // Keep server pagination in sync with known catalog totals (avoids infinite "Loading more…").
    useEffect(() => {
      const loaded = sourceVehicleCount ?? processedVehicles.length;
      if (typeof catalogTotal === 'number' && catalogTotal >= 0) {
        setServerHasMore(loaded < catalogTotal);
        return;
      }
      if (!onRequestMoreVehicles) {
        setServerHasMore(false);
      }
    }, [catalogTotal, sourceVehicleCount, processedVehicles.length, onRequestMoreVehicles]);

    // Infinite scroll: load-more sentinel must use the real scroll container as root (MobileLayout main), not the viewport.
    useLayoutEffect(() => {
      if (!hasMore) {
        setIsLoadingMore(false);
        isLoadingMoreRef.current = false;
        return;
      }

      const node = loadMoreRef.current;
      if (!node) return;

      let cancelled = false;
      let observer: IntersectionObserver | null = null;

      const attach = () => {
        if (cancelled || !loadMoreRef.current) return;
        const rootEl = getScrollableAncestor(loadMoreRef.current);
        observer = new IntersectionObserver(
          entries => {
            if (!entries[0]?.isIntersecting) return;
            if (!hasMoreRef.current || isLoadingMoreRef.current) return;
            isLoadingMoreRef.current = true;
            setIsLoadingMore(true);

            const bumpLocalPage = () => {
              setCurrentPage(p => p + 1);
              setIsLoadingMore(false);
              isLoadingMoreRef.current = false;
            };

            // Prefer revealing already-loaded rows first; only hit the API when local pages are exhausted.
            if (currentPageRef.current < totalPagesRef.current) {
              window.setTimeout(bumpLocalPage, 120);
              return;
            }

            if (onRequestMoreVehicles) {
              void onRequestMoreVehicles()
                .then(more => {
                  setServerHasMore(!!more);
                  if (more) setCurrentPage(p => p + 1);
                })
                .catch(() => {
                  setServerHasMore(false);
                })
                .finally(() => {
                  // Always clear loading — effect cleanup must not leave the spinner stuck.
                  setIsLoadingMore(false);
                  isLoadingMoreRef.current = false;
                });
              return;
            }

            window.setTimeout(bumpLocalPage, 200);
          },
          {
            root: rootEl ?? null,
            rootMargin: '0px 0px 320px 0px',
            threshold: 0,
          }
        );
        observer.observe(loadMoreRef.current);
      };

      // Double rAF: scroll root and sentinel positions are stable after MobileLayout flex + list paint (WebView / PWA).
      let raf2 = 0;
      const raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(attach);
      });

      return () => {
        cancelled = true;
        cancelAnimationFrame(raf1);
        cancelAnimationFrame(raf2);
        observer?.disconnect();
        setIsLoadingMore(false);
        isLoadingMoreRef.current = false;
      };
    }, [
      hasMore,
      currentPage,
      totalPages,
      processedVehicles.length,
      isLoading,
      onRequestMoreVehicles,
    ]);

    const toggleTempPriceBucket = (id: string) => {
      setTempFilters(prev => {
        const has = prev.selectedPriceBuckets.includes(id);
        return {
          ...prev,
          selectedPriceBuckets: has
            ? prev.selectedPriceBuckets.filter(x => x !== id)
            : [...prev.selectedPriceBuckets, id],
        };
      });
    };

    const renderMobileFilterRightPanel = () => {
      const handleTempSelect = (e: React.ChangeEvent<HTMLSelectElement>) => {
        const { name, value } = e.target;
        setTempFilters(prev => {
          const newState = { ...prev, [name]: value } as typeof prev;
          if (name === 'categoryFilter') {
            newState.makeFilter = '';
            newState.modelFilter = '';
            newState.fuelTypeFilter = '';
            newState.transmissionFilter = '';
            newState.ownershipFilter = '';
            newState.yearFilter = '0';
            newState.yearMin = null;
            newState.yearMax = null;
          } else if (name === 'makeFilter') {
            newState.modelFilter = '';
            newState.fuelTypeFilter = '';
            newState.transmissionFilter = '';
            newState.ownershipFilter = '';
            newState.yearFilter = '0';
            newState.yearMin = null;
            newState.yearMax = null;
          } else if (name === 'modelFilter') {
            newState.fuelTypeFilter = '';
            newState.transmissionFilter = '';
            newState.ownershipFilter = '';
            newState.yearFilter = '0';
            newState.yearMin = null;
            newState.yearMax = null;
          }
          return newState;
        });
      };

      const selectedRowClass = (selected: boolean) =>
        selected
          ? 'bg-orange-50 border-l-4 border-orange-500 pl-2'
          : 'border-l-4 border-transparent pl-2';

      const rowCheckbox = (key: string, label: string, checked: boolean, onToggle: () => void) => (
        <label
          key={key}
          className={`flex cursor-pointer items-center gap-3 border-b border-gray-100 py-3 active:bg-gray-50 ${selectedRowClass(checked)}`}
        >
          <input
            type="checkbox"
            checked={checked}
            onChange={onToggle}
            className="h-4 w-4 shrink-0 rounded border-gray-400"
            style={{ accentColor: '#EA580C' }}
          />
          <span
            className={`text-sm ${checked ? 'font-semibold text-gray-900' : 'font-medium text-gray-900'}`}
          >
            {label}
          </span>
          {checked && (
            <svg
              className="ml-auto h-4 w-4 shrink-0 text-orange-600"
              fill="currentColor"
              viewBox="0 0 20 20"
              aria-hidden
            >
              <path
                fillRule="evenodd"
                d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                clipRule="evenodd"
              />
            </svg>
          )}
        </label>
      );

      const rowRadio = (
        key: string,
        label: string,
        checked: boolean,
        onSelect: () => void,
        groupName: string
      ) => (
        <label
          key={key}
          className={`flex cursor-pointer items-center gap-3 border-b border-gray-100 py-3 active:bg-gray-50 ${selectedRowClass(checked)}`}
        >
          <input
            type="radio"
            name={groupName}
            checked={checked}
            onChange={onSelect}
            className="h-4 w-4 shrink-0"
            style={{ accentColor: '#EA580C' }}
          />
          <span
            className={`text-sm ${checked ? 'font-semibold text-gray-900' : 'font-medium text-gray-900'}`}
          >
            {label}
          </span>
          {checked && (
            <svg
              className="ml-auto h-4 w-4 shrink-0 text-orange-600"
              fill="currentColor"
              viewBox="0 0 20 20"
              aria-hidden
            >
              <path
                fillRule="evenodd"
                d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                clipRule="evenodd"
              />
            </svg>
          )}
        </label>
      );

      switch (mobileFilterCategory) {
        case 'price':
          return (
            <div className="pb-2">
              {MOBILE_PRICE_BUCKETS.map(b =>
                rowCheckbox(
                  b.id,
                  t(b.labelKey),
                  tempFilters.selectedPriceBuckets.includes(b.id),
                  () => toggleTempPriceBucket(b.id)
                )
              )}
            </div>
          );
        case 'brand':
          return (
            <div className="space-y-4 pb-2">
              <div>
                <label htmlFor="m-make" className="mb-1 block text-xs font-semibold text-gray-500">
                  {t('listings.mobileFilter.make')}
                </label>
                <select
                  id="m-make"
                  name="makeFilter"
                  value={tempFilters.makeFilter}
                  onChange={handleTempSelect}
                  className={`${formElementClass}${tempFilters.makeFilter ? ' border-orange-500 ring-1 ring-orange-200' : ''}`}
                >
                  <option value="">{t('listings.mobileFilter.anyMake')}</option>
                  {tempUniqueMakes.map(make => (
                    <option key={make} value={make}>
                      {make}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="m-model" className="mb-1 block text-xs font-semibold text-gray-500">
                  {t('listings.mobileFilter.model')}
                </label>
                <select
                  id="m-model"
                  name="modelFilter"
                  value={tempFilters.modelFilter}
                  onChange={handleTempSelect}
                  disabled={!tempFilters.makeFilter || tempAvailableModels.length === 0}
                  className={`${formElementClass}${tempFilters.modelFilter ? ' border-orange-500 ring-1 ring-orange-200' : ''}`}
                >
                  <option value="">{t('listings.mobileFilter.anyModel')}</option>
                  {tempAvailableModels.map(model => (
                    <option key={model} value={model}>
                      {model}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          );
        case 'body':
          return (
            <div className="pb-2">
              {rowCheckbox(
                'all-cat',
                t('listings.mobileFilter.allBodyTypes'),
                tempFilters.categoryFilter === 'ALL' || !tempFilters.categoryFilter,
                () =>
                  setTempFilters(p => ({ ...p, categoryFilter: 'ALL' as VehicleCategory | 'ALL' }))
              )}
              {uniqueCategories.map(cat =>
                rowCheckbox(
                  `cat-${cat}`,
                  String(cat)
                    .replace(/_/g, ' ')
                    .replace(/\b\w/g, l => l.toUpperCase()),
                  tempFilters.categoryFilter === cat,
                  () => setTempFilters(p => ({ ...p, categoryFilter: cat as VehicleCategory }))
                )
              )}
            </div>
          );
        case 'year':
          return (
            <div className="space-y-1 pb-2">
              {rowRadio(
                'any-year',
                t('listings.mobileFilter.anyYear'),
                tempFilters.yearFilter === '0',
                () =>
                  setTempFilters(p => ({ ...p, yearFilter: '0', yearMin: null, yearMax: null })),
                'm-year'
              )}
              {tempUniqueYears.map(year =>
                rowRadio(
                  `year-${year}`,
                  String(year),
                  tempFilters.yearFilter === String(year),
                  () =>
                    setTempFilters(p => ({
                      ...p,
                      yearFilter: String(year),
                      yearMin: null,
                      yearMax: null,
                    })),
                  'm-year'
                )
              )}
            </div>
          );
        case 'kms': {
          const handleMileage = (e: React.ChangeEvent<HTMLInputElement>) => {
            const { name, value } = e.target;
            const val = parseInt(value, 10);
            setTempFilters(prev => {
              const currentRange = prev.mileageRange;
              const newRange = { ...currentRange, [name]: val };
              if (name === 'min' && newRange.min > currentRange.max) newRange.max = newRange.min;
              else if (name === 'max' && newRange.max < currentRange.min)
                newRange.min = newRange.max;
              return { ...prev, mileageRange: newRange };
            });
          };
          return (
            <div className="space-y-3 pb-4">
              <div className="flex justify-between text-xs text-gray-600">
                <span>{tempFilters.mileageRange.min.toLocaleString('en-IN')} km</span>
                <span>{tempFilters.mileageRange.max.toLocaleString('en-IN')} km</span>
              </div>
              <div className="relative flex h-8 items-center">
                <div className="relative h-1.5 w-full rounded-full bg-gray-200">
                  <div
                    className="absolute h-1.5 rounded-full bg-gray-800"
                    style={{
                      left: `${((tempFilters.mileageRange.min - MIN_MILEAGE) / (MAX_MILEAGE - MIN_MILEAGE)) * 100}%`,
                      right: `${100 - ((tempFilters.mileageRange.max - MIN_MILEAGE) / (MAX_MILEAGE - MIN_MILEAGE)) * 100}%`,
                    }}
                  />
                </div>
                <input
                  name="min"
                  type="range"
                  min={MIN_MILEAGE}
                  max={MAX_MILEAGE}
                  step={1000}
                  value={tempFilters.mileageRange.min}
                  onChange={handleMileage}
                  className="mobile-filter-slider absolute z-20 h-1.5 w-full appearance-none bg-transparent"
                />
                <input
                  name="max"
                  type="range"
                  min={MIN_MILEAGE}
                  max={MAX_MILEAGE}
                  step={1000}
                  value={tempFilters.mileageRange.max}
                  onChange={handleMileage}
                  className="mobile-filter-slider absolute z-30 h-1.5 w-full appearance-none bg-transparent"
                />
              </div>
            </div>
          );
        }
        case 'fuel':
          return (
            <div className="space-y-1 pb-2">
              {rowRadio(
                'any-fuel',
                t('listings.mobileFilter.anyFuel'),
                !tempFilters.fuelTypeFilter?.trim(),
                () => setTempFilters(p => ({ ...p, fuelTypeFilter: '' })),
                'm-fuel'
              )}
              {tempUniqueFuelTypes.map(fuel =>
                rowRadio(
                  `fuel-${fuel}`,
                  fuel,
                  tempFilters.fuelTypeFilter === fuel,
                  () => setTempFilters(p => ({ ...p, fuelTypeFilter: fuel })),
                  'm-fuel'
                )
              )}
            </div>
          );
        case 'transmission':
          return (
            <div className="space-y-1 pb-2">
              {rowRadio(
                'any-transmission',
                t('listings.mobileFilter.anyTransmission'),
                !tempFilters.transmissionFilter?.trim(),
                () => setTempFilters(p => ({ ...p, transmissionFilter: '' })),
                'm-transmission'
              )}
              {tempUniqueTransmissions.map(tr =>
                rowRadio(
                  `transmission-${tr}`,
                  tr,
                  tempFilters.transmissionFilter === tr,
                  () => setTempFilters(p => ({ ...p, transmissionFilter: tr })),
                  'm-transmission'
                )
              )}
            </div>
          );
        case 'ownership':
          return (
            <div className="space-y-1 pb-2">
              {(
                [
                  {
                    id: '' as OwnershipFilterValue,
                    label: t('listings.mobileFilter.anyOwnership'),
                  },
                  { id: '1' as OwnershipFilterValue, label: t('listings.mobileFilter.owner1') },
                  { id: '2' as OwnershipFilterValue, label: t('listings.mobileFilter.owner2') },
                  {
                    id: '3plus' as OwnershipFilterValue,
                    label: t('listings.mobileFilter.owner3plus'),
                  },
                ] as const
              ).map(opt =>
                rowRadio(
                  opt.id || 'any-ownership',
                  opt.label,
                  tempFilters.ownershipFilter === opt.id,
                  () => setTempFilters(p => ({ ...p, ownershipFilter: opt.id })),
                  'm-ownership'
                )
              )}
            </div>
          );
        case 'state':
          // Native <select> pickers misalign on iOS when body is position:fixed (modal scroll lock).
          // Radio list matches year/ownership panels and stays inside the scrollable panel.
          return (
            <div className="space-y-1 pb-2">
              {rowRadio(
                'any-state',
                t('listings.mobileFilter.anyState'),
                !tempFilters.stateFilter?.trim(),
                () => setTempFilters(p => ({ ...p, stateFilter: '' })),
                'm-state'
              )}
              {uniqueStates.map(st =>
                rowRadio(
                  st.code,
                  st.name,
                  tempFilters.stateFilter === st.code,
                  () => setTempFilters(p => ({ ...p, stateFilter: st.code })),
                  'm-state'
                )
              )}
            </div>
          );
        default:
          return null;
      }
    };

    if (isWishlistMode) {
      return (
        <div className="animate-fade-in container mx-auto py-8">
          <h1 className="mb-5 border-b border-gray-200 pb-3 text-3xl font-extrabold text-reride-text-dark dark:border-gray-200 dark:text-reride-text-dark">
            {categoryTitle}
          </h1>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {isLoading ? (
              Array.from({ length: 3 }).map((_, index) => <VehicleCardSkeleton key={index} />)
            ) : paginatedVehicles.length > 0 ? (
              <>
                {paginatedVehicles.map(vehicle => (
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
                    dealLabel={dealLabelByVehicleId.get(vehicle.id)}
                  />
                ))}
                {hasMore && (
                  <div ref={loadMoreRef} className="col-span-full flex justify-center py-6">
                    {isLoadingMore ? (
                      <div className="h-8 w-8 animate-spin rounded-full border-2 border-orange-500 border-t-transparent" />
                    ) : (
                      <div className="h-16" />
                    )}
                  </div>
                )}
              </>
            ) : (
              <div className="col-span-full rounded-xl bg-white py-16 text-center shadow-soft-lg">
                <h3 className="text-xl font-semibold text-reride-text-dark dark:text-brand-gray-200">
                  Your Wishlist is Empty
                </h3>
                <p className="mt-2 text-reride-text dark:text-reride-text">
                  Click the heart icon on any vehicle to save it here.
                </p>
                {onBrowseAll ? (
                  <button type="button" onClick={onBrowseAll} className="btn-brand-primary mt-4">
                    Browse Vehicles
                  </button>
                ) : null}
              </div>
            )}
          </div>
        </div>
      );
    }

    const formElementClass =
      'block w-full p-3 border border-gray-300 dark:border-gray-300 rounded-lg focus:outline-none transition bg-white dark:bg-white dark:text-reride-text-dark disabled:bg-reride-light-gray dark:disabled:bg-reride-light-gray disabled:cursor-not-allowed';

    const renderFilterControls = (isMobile: boolean) => {
      const state = isMobile
        ? tempFilters
        : {
            categoryFilter,
            makeFilter,
            modelFilter,
            priceRange,
            mileageRange,
            fuelTypeFilter,
            yearFilter,
            stateFilter,
            transmissionFilter,
            ownershipFilter,
          };

      const handleRangeChange = (
        e: React.ChangeEvent<HTMLInputElement>,
        rangeType: 'price' | 'mileage'
      ) => {
        const { name, value } = e.target;
        const val = parseInt(value, 10);

        if (isMobile) {
          setTempFilters(prev => {
            const currentRange = rangeType === 'price' ? prev.priceRange : prev.mileageRange;
            const newRange = { ...currentRange, [name]: val };

            // Ensure min doesn't exceed max and vice versa
            if (name === 'min' && newRange.min > currentRange.max) {
              newRange.max = newRange.min;
            } else if (name === 'max' && newRange.max < currentRange.min) {
              newRange.min = newRange.max;
            }

            return rangeType === 'price'
              ? { ...prev, priceRange: newRange }
              : { ...prev, mileageRange: newRange };
          });
        } else {
          const setter = rangeType === 'price' ? setPriceRange : setMileageRange;
          setter(prev => {
            const newRange = { ...prev, [name]: val };

            // Ensure min doesn't exceed max and vice versa
            if (name === 'min' && newRange.min > prev.max) {
              newRange.max = newRange.min;
            } else if (name === 'max' && newRange.max < prev.min) {
              newRange.min = newRange.max;
            }

            return newRange;
          });
        }
      };

      const handleSelectChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
        const { name, value } = e.target;
        if (isMobile) {
          setTempFilters(prev => {
            const newState = { ...prev, [name]: value };
            if (name === 'categoryFilter') {
              newState.makeFilter = '';
              newState.modelFilter = '';
              newState.fuelTypeFilter = '';
              newState.transmissionFilter = '';
              newState.ownershipFilter = '';
              newState.yearFilter = '0';
              newState.yearMin = null;
              newState.yearMax = null;
            } else if (name === 'makeFilter') {
              newState.modelFilter = '';
              newState.fuelTypeFilter = '';
              newState.transmissionFilter = '';
              newState.ownershipFilter = '';
              newState.yearFilter = '0';
              newState.yearMin = null;
              newState.yearMax = null;
            } else if (name === 'modelFilter') {
              newState.fuelTypeFilter = '';
              newState.transmissionFilter = '';
              newState.ownershipFilter = '';
              newState.yearFilter = '0';
              newState.yearMin = null;
              newState.yearMax = null;
            }
            return newState;
          });
        } else {
          switch (name) {
            case 'categoryFilter':
              setCategoryFilter(value as VehicleCategory | 'ALL');
              setMakeFilter('');
              setModelFilter('');
              setFuelTypeFilter('');
              setTransmissionFilter('');
              setOwnershipFilter('');
              setYearFilter('0');
              setYearBounds({ min: null, max: null });
              void onCategoryChange?.(value as VehicleCategory | 'ALL');
              break;
            case 'makeFilter':
              setMakeFilter(value);
              setModelFilter('');
              setFuelTypeFilter('');
              setTransmissionFilter('');
              setOwnershipFilter('');
              setYearFilter('0');
              setYearBounds({ min: null, max: null });
              break;
            case 'modelFilter':
              setModelFilter(value);
              setFuelTypeFilter('');
              setTransmissionFilter('');
              setOwnershipFilter('');
              setYearFilter('0');
              setYearBounds({ min: null, max: null });
              break;
            case 'fuelTypeFilter':
              setFuelTypeFilter(value);
              break;
            case 'yearFilter':
              setYearFilter(value);
              setYearBounds({ min: null, max: null });
              break;
            case 'transmissionFilter':
              setTransmissionFilter(value);
              break;
            case 'ownershipFilter':
              setOwnershipFilter((value || '') as OwnershipFilterValue);
              break;
            case 'stateFilter':
              setStateFilter(value);
              setIsStateFilterUserSet(true); // Mark as user-set
              break;
          }
        }
      };

      const formatCategoryLabel = (cat: string) =>
        cat
          .replace(/_/g, ' ')
          .toLowerCase()
          .replace(/\b\w/g, l => l.toUpperCase());

      // Mobile web bottom sheet keeps compact selects; desktop uses radio sections.
      if (isMobile) {
        return (
          <div className="space-y-4">
            <div>
              <label
                htmlFor="category-select"
                className="mb-1 block text-sm font-medium text-reride-text-dark dark:text-reride-text-dark"
              >
                Category
              </label>
              <select
                id="category-select"
                name="categoryFilter"
                value={state.categoryFilter}
                onChange={handleSelectChange}
                className={formElementClass}
              >
                <option value="ALL">All Categories</option>
                {uniqueCategories.map(cat => (
                  <option key={cat} value={cat}>
                    {formatCategoryLabel(cat)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="make-filter"
                className="mb-1 block text-sm font-medium text-reride-text-dark dark:text-reride-text-dark"
              >
                Make
              </label>
              <select
                id="make-filter"
                name="makeFilter"
                value={state.makeFilter}
                onChange={handleSelectChange}
                className={formElementClass}
              >
                <option value="">Any Make</option>
                {tempUniqueMakes.map(make => (
                  <option key={make} value={make}>
                    {make}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="model-filter"
                className="mb-1 block text-sm font-medium text-reride-text-dark dark:text-reride-text-dark"
              >
                Model
              </label>
              <select
                id="model-filter"
                name="modelFilter"
                value={state.modelFilter}
                onChange={handleSelectChange}
                disabled={!state.makeFilter || tempAvailableModels.length === 0}
                className={formElementClass}
              >
                <option value="">Any Model</option>
                {tempAvailableModels.map(model => (
                  <option key={model} value={model}>
                    {model}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="price-range-min"
                className="mb-2 block text-sm font-medium text-reride-text-dark dark:text-reride-text-dark"
              >
                Price Range
              </label>
              <div className="flex items-center justify-between text-xs text-brand-gray-600 dark:text-reride-text">
                <span>₹{state.priceRange.min.toLocaleString('en-IN')}</span>
                <span>₹{state.priceRange.max.toLocaleString('en-IN')}</span>
              </div>
              <div className="relative flex h-8 items-center">
                <div className="relative h-1.5 w-full rounded-full bg-reride-light-gray dark:bg-brand-gray-600">
                  <div
                    className="absolute h-1.5 rounded-full"
                    style={{
                      left: `${((state.priceRange.min - MIN_PRICE) / (MAX_PRICE - MIN_PRICE)) * 100}%`,
                      right: `${100 - ((state.priceRange.max - MIN_PRICE) / (MAX_PRICE - MIN_PRICE)) * 100}%`,
                      background: 'var(--gradient-warm)',
                    }}
                  ></div>
                </div>
                <input
                  id="price-range-min"
                  name="min"
                  type="range"
                  min={MIN_PRICE}
                  max={MAX_PRICE}
                  step="10000"
                  value={state.priceRange.min}
                  onChange={e => handleRangeChange(e, 'price')}
                  className="slider-thumb absolute z-20 h-1.5 w-full appearance-none bg-transparent"
                />
                <input
                  name="max"
                  type="range"
                  min={MIN_PRICE}
                  max={MAX_PRICE}
                  step="10000"
                  value={state.priceRange.max}
                  onChange={e => handleRangeChange(e, 'price')}
                  className="slider-thumb absolute z-30 h-1.5 w-full appearance-none bg-transparent"
                />
              </div>
            </div>
            <div>
              <label
                htmlFor="mileage-range-min"
                className="mb-2 block text-sm font-medium text-reride-text-dark dark:text-reride-text-dark"
              >
                Mileage (kms)
              </label>
              <div className="flex items-center justify-between text-xs text-brand-gray-600 dark:text-reride-text">
                <span>{state.mileageRange.min.toLocaleString('en-IN')}</span>
                <span>{state.mileageRange.max.toLocaleString('en-IN')}</span>
              </div>
              <div className="relative flex h-8 items-center">
                <div className="relative h-1.5 w-full rounded-full bg-reride-light-gray dark:bg-brand-gray-600">
                  <div
                    className="absolute h-1.5 rounded-full"
                    style={{
                      left: `${((state.mileageRange.min - MIN_MILEAGE) / (MAX_MILEAGE - MIN_MILEAGE)) * 100}%`,
                      right: `${100 - ((state.mileageRange.max - MIN_MILEAGE) / (MAX_MILEAGE - MIN_MILEAGE)) * 100}%`,
                      background: 'var(--gradient-warm)',
                    }}
                  ></div>
                </div>
                <input
                  id="mileage-range-min"
                  name="min"
                  type="range"
                  min={MIN_MILEAGE}
                  max={MAX_MILEAGE}
                  step="1000"
                  value={state.mileageRange.min}
                  onChange={e => handleRangeChange(e, 'mileage')}
                  className="slider-thumb absolute z-20 h-1.5 w-full appearance-none bg-transparent"
                />
                <input
                  name="max"
                  type="range"
                  min={MIN_MILEAGE}
                  max={MAX_MILEAGE}
                  step="1000"
                  value={state.mileageRange.max}
                  onChange={e => handleRangeChange(e, 'mileage')}
                  className="slider-thumb absolute z-30 h-1.5 w-full appearance-none bg-transparent"
                />
              </div>
            </div>
            <div>
              <label
                htmlFor="fuel-type-filter"
                className="mb-1 block text-sm font-medium text-reride-text-dark dark:text-reride-text-dark"
              >
                Fuel Type
              </label>
              <select
                id="fuel-type-filter"
                name="fuelTypeFilter"
                value={state.fuelTypeFilter}
                onChange={handleSelectChange}
                className={formElementClass}
              >
                <option value="">Any Fuel Type</option>
                {tempUniqueFuelTypes.map(fuel => (
                  <option key={fuel} value={fuel}>
                    {fuel}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="year-filter"
                className="mb-1 block text-sm font-medium text-reride-text-dark dark:text-reride-text-dark"
              >
                Year
              </label>
              <select
                id="year-filter"
                name="yearFilter"
                value={state.yearFilter}
                onChange={handleSelectChange}
                className={formElementClass}
              >
                <option value="0">Any Year</option>
                {tempUniqueYears.map(year => (
                  <option key={year} value={year}>
                    {year}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="transmission-filter-web"
                className="mb-1 block text-sm font-medium text-reride-text-dark dark:text-reride-text-dark"
              >
                {t('listings.mobileFilter.catTransmission')}
              </label>
              <select
                id="transmission-filter-web"
                name="transmissionFilter"
                value={state.transmissionFilter}
                onChange={handleSelectChange}
                className={formElementClass}
              >
                <option value="">{t('listings.mobileFilter.anyTransmission')}</option>
                {tempUniqueTransmissions.map(tr => (
                  <option key={tr} value={tr}>
                    {tr}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="ownership-filter-web"
                className="mb-1 block text-sm font-medium text-reride-text-dark dark:text-reride-text-dark"
              >
                {t('listings.mobileFilter.catOwnership')}
              </label>
              <select
                id="ownership-filter-web"
                name="ownershipFilter"
                value={state.ownershipFilter}
                onChange={handleSelectChange}
                className={formElementClass}
              >
                <option value="">{t('listings.mobileFilter.anyOwnership')}</option>
                <option value="1">{t('listings.mobileFilter.owner1')}</option>
                <option value="2">{t('listings.mobileFilter.owner2')}</option>
                <option value="3plus">{t('listings.mobileFilter.owner3plus')}</option>
              </select>
            </div>
            <div>
              <label
                htmlFor="state-filter"
                className="mb-1 block text-sm font-medium text-reride-text-dark dark:text-reride-text-dark"
              >
                State
              </label>
              <select
                id="state-filter"
                name="stateFilter"
                value={state.stateFilter}
                onChange={handleSelectChange}
                className={formElementClass}
              >
                <option value="">Any State</option>
                {uniqueStates.map(st => (
                  <option key={st.code} value={st.code}>
                    {st.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        );
      }

      const activePriceBucket =
        selectedPriceBuckets.length === 1
          ? selectedPriceBuckets[0]
          : selectedPriceBuckets.length === 0 &&
              priceRange.min === MIN_PRICE &&
              priceRange.max === MAX_PRICE
            ? 'any'
            : '';

      const applyDesktopPriceBucket = (id: string) => {
        if (id === 'any') {
          setSelectedPriceBuckets([]);
          setPriceRange({ min: MIN_PRICE, max: MAX_PRICE });
          return;
        }
        const bucket = MOBILE_PRICE_BUCKETS.find(b => b.id === id);
        if (!bucket) return;
        setSelectedPriceBuckets([id]);
        setPriceRange({ min: bucket.min, max: Math.min(bucket.max, MAX_PRICE) });
      };

      const applyDesktopCategory = (value: VehicleCategory | 'ALL') => {
        setCategoryFilter(value);
        setMakeFilter('');
        setModelFilter('');
        setFuelTypeFilter('');
        setTransmissionFilter('');
        setOwnershipFilter('');
        setYearFilter('0');
        setYearBounds({ min: null, max: null });
        void onCategoryChange?.(value);
      };

      const applyDesktopMake = (value: string) => {
        setMakeFilter(value);
        setModelFilter('');
        setFuelTypeFilter('');
        setTransmissionFilter('');
        setOwnershipFilter('');
        setYearFilter('0');
        setYearBounds({ min: null, max: null });
      };

      const radioRow = (
        name: string,
        value: string,
        checked: boolean,
        label: string,
        onPick: () => void
      ) => (
        <label
          key={`${name}-${value || 'any'}`}
          className="relative flex cursor-pointer select-none items-center gap-3 py-1.5"
        >
          <span
            className={`relative flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border-2 ${
              checked ? 'border-[#1B2A4A]' : 'border-gray-300'
            }`}
            aria-hidden
          >
            {checked ? <span className="h-2.5 w-2.5 rounded-full bg-[#1B2A4A]" /> : null}
          </span>
          <input
            type="radio"
            className="sr-only"
            name={name}
            value={value}
            checked={checked}
            onChange={onPick}
          />
          <span
            className={`text-[14px] leading-snug ${checked ? 'font-semibold text-[#1B2A4A]' : 'font-normal text-gray-600'}`}
          >
            {label}
          </span>
        </label>
      );

      const filterSection = (title: string, children: React.ReactNode) => (
        <section className="mt-4 border-t border-gray-200 pt-4 first:mt-0 first:border-0 first:pt-0">
          <h3 className="mb-1.5 text-[11px] font-bold uppercase tracking-[0.08em] text-[#1B2A4A]">
            {title}
          </h3>
          <div className="flex flex-col">{children}</div>
        </section>
      );

      return (
        <div className="desktop-filter-panel">
          {filterSection(
            t('listings.filterSection.vehicleType', { defaultValue: 'Vehicle Type' }),
            <>
              {radioRow(
                'desktop-category',
                'ALL',
                state.categoryFilter === 'ALL',
                t('listings.mobileFilter.allBodyTypes'),
                () => applyDesktopCategory('ALL')
              )}
              {uniqueCategories.map(cat =>
                radioRow(
                  'desktop-category',
                  cat,
                  state.categoryFilter === cat,
                  formatCategoryLabel(cat),
                  () => applyDesktopCategory(cat as VehicleCategory)
                )
              )}
            </>
          )}

          {filterSection(
            t('listings.mobileFilter.catPrice'),
            <>
              {radioRow(
                'desktop-price',
                'any',
                activePriceBucket === 'any',
                t('listings.filterSection.anyPrice', { defaultValue: 'Any Price' }),
                () => applyDesktopPriceBucket('any')
              )}
              {MOBILE_PRICE_BUCKETS.map(b =>
                radioRow('desktop-price', b.id, activePriceBucket === b.id, t(b.labelKey), () =>
                  applyDesktopPriceBucket(b.id)
                )
              )}
            </>
          )}

          {filterSection(
            t('listings.filterSection.brand', { defaultValue: 'Brand' }),
            <>
              {radioRow(
                'desktop-make',
                '',
                !state.makeFilter,
                t('listings.mobileFilter.anyMake'),
                () => applyDesktopMake('')
              )}
              {uniqueMakes.map(make =>
                radioRow('desktop-make', make, state.makeFilter === make, make, () =>
                  applyDesktopMake(make)
                )
              )}
              {state.makeFilter ? (
                <div className="mt-2 pl-1">
                  <label
                    htmlFor="model-filter-desktop"
                    className="mb-1 block text-xs font-medium text-gray-500"
                  >
                    {t('listings.mobileFilter.model')}
                  </label>
                  <select
                    id="model-filter-desktop"
                    name="modelFilter"
                    value={state.modelFilter}
                    onChange={handleSelectChange}
                    disabled={availableModels.length === 0}
                    className={`${formElementClass} py-2 text-sm`}
                  >
                    <option value="">{t('listings.mobileFilter.anyModel')}</option>
                    {availableModels.map(model => (
                      <option key={model} value={model}>
                        {model}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}
            </>
          )}

          {filterSection(
            t('listings.mobileFilter.catFuel'),
            <>
              {radioRow(
                'desktop-fuel',
                '',
                !state.fuelTypeFilter,
                t('listings.mobileFilter.anyFuel'),
                () => setFuelTypeFilter('')
              )}
              {uniqueFuelTypes.map(fuel =>
                radioRow('desktop-fuel', fuel, state.fuelTypeFilter === fuel, fuel, () =>
                  setFuelTypeFilter(fuel)
                )
              )}
            </>
          )}

          {filterSection(
            t('listings.mobileFilter.catTransmission'),
            <>
              {radioRow(
                'desktop-transmission',
                '',
                !state.transmissionFilter,
                t('listings.mobileFilter.anyTransmission'),
                () => setTransmissionFilter('')
              )}
              {uniqueTransmissions.map(tr =>
                radioRow('desktop-transmission', tr, state.transmissionFilter === tr, tr, () =>
                  setTransmissionFilter(tr)
                )
              )}
            </>
          )}

          {filterSection(
            t('listings.mobileFilter.catOwnership'),
            <>
              {radioRow(
                'desktop-ownership',
                '',
                !state.ownershipFilter,
                t('listings.mobileFilter.anyOwnership'),
                () => setOwnershipFilter('')
              )}
              {radioRow(
                'desktop-ownership',
                '1',
                state.ownershipFilter === '1',
                t('listings.mobileFilter.owner1'),
                () => setOwnershipFilter('1')
              )}
              {radioRow(
                'desktop-ownership',
                '2',
                state.ownershipFilter === '2',
                t('listings.mobileFilter.owner2'),
                () => setOwnershipFilter('2')
              )}
              {radioRow(
                'desktop-ownership',
                '3plus',
                state.ownershipFilter === '3plus',
                t('listings.mobileFilter.owner3plus'),
                () => setOwnershipFilter('3plus')
              )}
            </>
          )}

          {filterSection(
            t('listings.mobileFilter.catYear'),
            <>
              {radioRow(
                'desktop-year',
                '0',
                state.yearFilter === '0' || !state.yearFilter,
                t('listings.mobileFilter.anyYear'),
                () => {
                  setYearFilter('0');
                  setYearBounds({ min: null, max: null });
                }
              )}
              {uniqueYears.slice(0, 12).map(year =>
                radioRow(
                  'desktop-year',
                  String(year),
                  state.yearFilter === String(year),
                  String(year),
                  () => {
                    setYearFilter(String(year));
                    setYearBounds({ min: null, max: null });
                  }
                )
              )}
            </>
          )}

          {filterSection(
            t('listings.mobileFilter.catKms'),
            <div className="pt-1">
              <div className="mb-1 flex items-center justify-between text-xs text-gray-500">
                <span>{state.mileageRange.min.toLocaleString('en-IN')} km</span>
                <span>{state.mileageRange.max.toLocaleString('en-IN')} km</span>
              </div>
              <div className="relative flex h-8 items-center">
                <div className="relative h-1.5 w-full rounded-full bg-gray-200">
                  <div
                    className="absolute h-1.5 rounded-full bg-[#1B2A4A]"
                    style={{
                      left: `${((state.mileageRange.min - MIN_MILEAGE) / (MAX_MILEAGE - MIN_MILEAGE)) * 100}%`,
                      right: `${100 - ((state.mileageRange.max - MIN_MILEAGE) / (MAX_MILEAGE - MIN_MILEAGE)) * 100}%`,
                    }}
                  />
                </div>
                <input
                  id="mileage-range-min-desktop"
                  name="min"
                  type="range"
                  min={MIN_MILEAGE}
                  max={MAX_MILEAGE}
                  step="1000"
                  value={state.mileageRange.min}
                  onChange={e => handleRangeChange(e, 'mileage')}
                  className="slider-thumb absolute z-20 h-1.5 w-full appearance-none bg-transparent"
                />
                <input
                  name="max"
                  type="range"
                  min={MIN_MILEAGE}
                  max={MAX_MILEAGE}
                  step="1000"
                  value={state.mileageRange.max}
                  onChange={e => handleRangeChange(e, 'mileage')}
                  className="slider-thumb absolute z-30 h-1.5 w-full appearance-none bg-transparent"
                />
              </div>
            </div>
          )}

          {filterSection(
            t('listings.mobileFilter.catState'),
            <>
              {radioRow(
                'desktop-state',
                '',
                !state.stateFilter,
                t('listings.mobileFilter.anyState'),
                () => {
                  setStateFilter('');
                  setIsStateFilterUserSet(false);
                }
              )}
              {uniqueStates.map(st =>
                radioRow('desktop-state', st.code, state.stateFilter === st.code, st.name, () => {
                  setStateFilter(st.code);
                  setIsStateFilterUserSet(true);
                })
              )}
            </>
          )}

          <button
            type="button"
            onClick={handleSaveSearch}
            className="mt-5 flex w-full items-center justify-center gap-2 rounded-md border border-gray-200 px-3 py-2.5 text-sm font-semibold text-[#1B2A4A] transition-colors hover:bg-gray-50"
          >
            <svg
              className="h-4 w-4"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              aria-hidden
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z"
              />
            </svg>
            {t('listings.saveSearchButton')}
          </button>
        </div>
      );
    };

    // Mobile App UI
    if (isMobileApp) {
      const showCompareBanner = comparisonList.length > 0 && Boolean(onOpenCompare);
      return (
        <div
          className="min-h-0 w-full"
          style={{
            background: 'linear-gradient(180deg, #FAFAFA 0%, #FFFFFF 100%)',
            paddingBottom: showCompareBanner ? '5.5rem' : undefined,
          }}
        >
          {/* Premium Search Bar — single pill with embedded submit button.
            Replaces the old card+button layout which truncated the placeholder. */}
          <div className="px-4 pb-3 pt-4">
            <div className="relative">
              <div
                className="group flex items-center gap-2 rounded-full border border-gray-200/80 bg-white py-1.5 pl-4 pr-1.5 transition-all focus-within:border-orange-400 focus-within:ring-4 focus-within:ring-orange-500/10"
                style={{ boxShadow: '0 6px 20px rgba(15, 23, 42, 0.06)' }}
              >
                <svg
                  className="h-5 w-5 flex-shrink-0 text-gray-400 transition-colors group-focus-within:text-orange-500"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                  aria-hidden
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2.25}
                    d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                  />
                </svg>

                <input
                  type="text"
                  placeholder="Search by brand, model, budget…"
                  value={searchQuery}
                  onChange={handleSearchQueryChange}
                  className="min-w-0 flex-1 border-0 bg-transparent py-2.5 text-[15px] leading-none text-gray-900 outline-none placeholder:text-gray-400"
                  style={{ fontSize: '16px' }}
                  aria-label="Search vehicles"
                  inputMode="search"
                  enterKeyHint="search"
                />

                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full text-gray-400 transition-all hover:bg-gray-100 hover:text-gray-600 active:scale-95"
                    aria-label="Clear search"
                  >
                    <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2.5}
                        d="M6 18L18 6M6 6l12 12"
                      />
                    </svg>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Marketplace-style filter chips + counts */}
          <div className="sticky-filter-bar mb-2 space-y-2 bg-[#F5F5F5] px-3 py-2.5">
            <div
              className="scrollbar-hide -mx-0.5 flex gap-2 overflow-x-auto px-0.5 pb-0.5"
              style={{ scrollbarWidth: 'none', WebkitOverflowScrolling: 'touch' }}
            >
              {(
                [
                  {
                    id: 'filter' as const,
                    label: t('listings.mobileFilter.chipFilter'),
                    onClick: () => handleOpenFilterModal(),
                  },
                  {
                    id: 'sort' as const,
                    label: t('listings.mobileFilter.chipSort'),
                    onClick: () => setIsSortSheetOpen(true),
                  },
                  {
                    id: 'price' as const,
                    label: t('listings.mobileFilter.chipPrice'),
                    onClick: () => handleOpenFilterModal('price'),
                  },
                  {
                    id: 'brand' as const,
                    label: t('listings.mobileFilter.chipBrand'),
                    onClick: () => handleOpenFilterModal('brand'),
                  },
                  {
                    id: 'body' as const,
                    label: t('listings.mobileFilter.chipBody'),
                    onClick: () => handleOpenFilterModal('body'),
                  },
                  {
                    id: 'year' as const,
                    label: t('listings.mobileFilter.chipYear'),
                    onClick: () => handleOpenFilterModal('year'),
                  },
                  {
                    id: 'fuel' as const,
                    label: t('listings.mobileFilter.chipFuel'),
                    onClick: () => handleOpenFilterModal('fuel'),
                  },
                ] as const
              ).map(chip => {
                const chipCategoryActive =
                  chip.id !== 'filter' && chip.id !== 'sort'
                    ? committedFilterCategoryMap[chip.id]
                    : false;
                const chipFilterActive = chip.id === 'filter' && activeFilterCount > 0;
                const chipSortActive = chip.id === 'sort' && sortOrder !== 'YEAR_DESC';
                const chipHighlighted = chipCategoryActive || chipFilterActive || chipSortActive;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={chip.onClick}
                    aria-pressed={chipHighlighted}
                    className={`relative flex-shrink-0 whitespace-nowrap rounded-full px-3.5 py-2 text-sm font-semibold transition-all active:scale-[0.98] ${
                      chipHighlighted
                        ? 'border border-[#222222] bg-[#222222] text-white shadow-sm'
                        : 'border border-dashed border-gray-800 bg-white text-gray-900'
                    }`}
                  >
                    {chip.label}
                    {chip.id === 'filter' && activeFilterCount > 0 && (
                      <span
                        className={`absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full border-2 px-1 text-[10px] font-bold ${
                          chipFilterActive
                            ? 'border-white bg-white text-[#222222]'
                            : 'border-[#F5F5F5] bg-red-500 text-white'
                        }`}
                      >
                        {activeFilterCount}
                      </span>
                    )}
                    {chipCategoryActive && (
                      <span
                        className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full border border-white bg-orange-400"
                        aria-hidden
                      />
                    )}
                  </button>
                );
              })}
            </div>
            <ListingTrustFilterBar value={trustFilter} onChange={setTrustFilter} className="px-1" />
            <div className="flex items-center justify-between px-1">
              <div>
                <p className="text-[11px] font-medium uppercase tracking-wide text-gray-500">
                  {t('listings.showing')}
                </p>
                <p className="text-sm font-bold text-gray-900">
                  {paginatedVehicles.length} {t('listings.of')}{' '}
                  {Math.max(processedVehicles.length, catalogTotal ?? 0)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsSortSheetOpen(true)}
                className="text-xs font-semibold text-orange-600"
              >
                {sortOptions[sortOrder as keyof typeof sortOptions] ?? sortOrder}
              </button>
            </div>
          </div>

          {/* Vehicle List - with proper spacing to prevent overlap with sticky filter bar */}
          <div className="vehicle-list-container px-4 pb-24">
            <div className="flex flex-col gap-4" data-testid="vehicle-results">
              {isLoading ? (
                Array.from({ length: 6 }).map((_, index) => (
                  <div
                    key={`skeleton-${index}`}
                    className="overflow-hidden rounded-2xl bg-white shadow-lg"
                    style={{
                      boxShadow: '0 2px 8px rgba(0, 0, 0, 0.06)',
                    }}
                  >
                    {/* Image skeleton - Amazon/Flipkart style */}
                    <div className="skeleton relative h-48 w-full overflow-hidden"></div>
                    <div className="space-y-3 p-4">
                      <div className="skeleton h-5 w-3/4 rounded"></div>
                      <div className="skeleton h-4 w-1/2 rounded"></div>
                      <div className="mt-2 flex gap-2">
                        <div className="skeleton h-3 w-16 rounded"></div>
                        <div className="skeleton h-3 w-16 rounded"></div>
                        <div className="skeleton h-3 w-16 rounded"></div>
                      </div>
                      <div className="skeleton mt-4 h-6 w-2/5 rounded"></div>
                    </div>
                  </div>
                ))
              ) : paginatedVehicles.length > 0 ? (
                <>
                  {paginatedVehicles.map(vehicle => (
                    <MobileVehicleCard
                      key={vehicle.id}
                      vehicle={vehicle}
                      onSelect={onSelectVehicle}
                      onToggleWishlist={onToggleWishlist}
                      onToggleCompare={onToggleCompare}
                      isInWishlist={wishlist.includes(vehicle.id)}
                      isInCompare={comparisonList.includes(vehicle.id)}
                      isCompareDisabled={isCompareDisabledForVehicle(
                        vehicle,
                        comparisonList,
                        comparisonCategory
                      )}
                      showActions={true}
                    />
                  ))}
                  {/* Infinite scroll trigger for mobile */}
                  {hasMore && (
                    <div ref={loadMoreRef} className="flex justify-center py-8">
                      {isLoadingMore ? (
                        <div className="flex items-center gap-3">
                          <div className="h-8 w-8 animate-spin rounded-full border-4 border-dashed border-orange-500"></div>
                          <span className="text-sm text-gray-600">{t('listings.loadingMore')}</span>
                        </div>
                      ) : (
                        <div className="h-20" />
                      )}
                    </div>
                  )}
                  {!hasMore && processedVehicles.length > BASE_ITEMS_PER_PAGE && (
                    <div className="py-4 text-center text-xs text-gray-600">
                      {t('listings.showingAll', { count: processedVehicles.length })}
                    </div>
                  )}
                </>
              ) : (
                <div
                  className="rounded-2xl bg-white px-4 py-16 text-center shadow-lg"
                  style={{
                    boxShadow: '0 2px 8px rgba(0, 0, 0, 0.06)',
                  }}
                >
                  {showCatalogLoadError ? (
                    <>
                      <div className="mx-auto mb-4 flex h-20 w-20 items-center justify-center rounded-full bg-amber-50">
                        <svg
                          className="h-10 w-10 text-amber-500"
                          fill="none"
                          stroke="currentColor"
                          viewBox="0 0 24 24"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                          />
                        </svg>
                      </div>
                      <h3 className="mb-2 text-xl font-bold text-gray-900">
                        {t('listings.loadErrorTitle')}
                      </h3>
                      <p className="mb-4 text-sm text-gray-600">{t('listings.loadErrorHint')}</p>
                      <button
                        type="button"
                        onClick={() => void onRetryLoadVehicles?.()}
                        className="rounded-xl px-5 py-2.5 font-semibold text-white transition-all active:scale-95"
                        style={{ background: 'linear-gradient(135deg, #FF6B35 0%, #FF8456 100%)' }}
                      >
                        {t('listings.retry')}
                      </button>
                    </>
                  ) : (
                    <>
                      <div className="mx-auto mb-4 flex h-20 w-20 items-center justify-center rounded-full bg-gray-100">
                        <svg
                          className="h-10 w-10 text-gray-400"
                          fill="none"
                          stroke="currentColor"
                          viewBox="0 0 24 24"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M9.172 16.172a4 4 0 015.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                          />
                        </svg>
                      </div>
                      <h3 className="mb-2 text-xl font-bold text-gray-900">
                        {t('listings.noVehiclesTitle')}
                      </h3>
                      <p className="text-sm text-gray-600">
                        {trustFilter
                          ? t('listings.noVehiclesTrustHint', {
                              defaultValue:
                                'No listings match this trust filter. Try another filter or browse all vehicles.',
                            })
                          : selectedCity?.trim()
                            ? t('listings.noVehiclesCityHint', {
                                city: selectedCity,
                                defaultValue: `No cars match your filters in ${selectedCity}. Try clearing filters or browse listings in another city.`,
                              })
                            : t('listings.noVehiclesHint')}
                      </p>
                      {sourceVehicleCount != null && sourceVehicleCount > 0 ? (
                        <button
                          type="button"
                          onClick={handleResetFilters}
                          className="mt-4 rounded-xl px-5 py-2.5 font-semibold text-white transition-all active:scale-95"
                          style={{
                            background: 'linear-gradient(135deg, #FF6B35 0%, #FF8456 100%)',
                          }}
                        >
                          {t('listings.resetFilters')}
                        </button>
                      ) : null}
                    </>
                  )}
                </div>
              )}
            </div>
          </div>

          <MobileMarketplaceFilterModal
            isOpen={isFilterModalOpen}
            onClose={handleCloseFilterModal}
            activeCategory={mobileFilterCategory}
            onActiveCategoryChange={setMobileFilterCategory}
            categoryActiveMap={tempFilterCategoryMap}
            t={t}
            footer={
              <div className="flex min-h-[56px] items-stretch">
                <button
                  type="button"
                  onClick={handleResetTempFilters}
                  className="flex flex-1 items-center justify-center gap-2 px-2 text-xs font-bold uppercase tracking-wide text-white"
                >
                  <svg
                    className="h-5 w-5 shrink-0 opacity-90"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M8 7h12M8 12h12m-12 5h12M4 7h.01M4 12h.01M4 17h.01"
                    />
                  </svg>
                  {t('listings.mobileFilter.clearAll')}
                </button>
                <div className="my-2 w-px shrink-0 self-stretch bg-white/25" aria-hidden="true" />
                <button
                  type="button"
                  onClick={handleApplyFilters}
                  className="mx-2 my-2 flex-[1.25] rounded-lg px-3 text-sm font-bold text-gray-900 transition-opacity active:opacity-90"
                  style={{ background: '#FFD700', boxShadow: '0 2px 8px rgba(0,0,0,0.12)' }}
                >
                  {t('listings.mobileFilter.viewResults', { count: mobileTempPreviewCount })}
                </button>
              </div>
            }
          >
            <>
              <style>{`
              .mobile-filter-slider { -webkit-appearance: none; appearance: none; background: transparent; pointer-events: none; }
              .mobile-filter-slider::-webkit-slider-thumb { -webkit-appearance: none; appearance: none; width: 20px; height: 20px; background-color: #222; border: 3px solid #fff; box-shadow: 0 0 0 1px #ccc; border-radius: 50%; cursor: pointer; pointer-events: auto; }
              .mobile-filter-slider::-moz-range-thumb { width: 20px; height: 20px; background-color: #222; border: 3px solid #fff; box-shadow: 0 0 0 1px #ccc; border-radius: 50%; cursor: pointer; pointer-events: auto; }
            `}</style>
              {renderMobileFilterRightPanel()}
            </>
          </MobileMarketplaceFilterModal>

          <MobileSortSheet
            isOpen={isSortSheetOpen}
            onClose={() => setIsSortSheetOpen(false)}
            sortOrder={sortOrder}
            onSortChange={value => {
              setSortOrder(value);
              setCurrentPage(1);
            }}
            options={sortOptions}
            t={t}
          />

          {showCompareBanner && onOpenCompare && (
            <CompareListBanner
              count={comparisonList.length}
              comparisonCategory={comparisonCategory}
              onOpenCompare={onOpenCompare}
              aboveBottomNav
            />
          )}
        </div>
      );
    }

    // Desktop UI (existing)
    const showCompareBanner = comparisonList.length > 0 && Boolean(onOpenCompare);
    return (
      <>
        <div className="relative min-h-screen bg-[#F7F8FA]">
          <div className="used-cars-page relative z-10 mx-auto grid w-full max-w-[1536px] grid-cols-1 gap-3 px-2 py-3 sm:px-3 md:grid-cols-[auto_1fr] md:gap-4 md:py-4 lg:gap-5 lg:px-4 lg:py-5 xl:px-5">
            {/* overflow-clip (not overflow-hidden): clips the collapse transition without
              making <aside> a scroll container that focus-scrolling can scroll empty.
              Inner `relative` keeps absolute descendants inside the scrollbox. */}
            <aside
              id="filters"
              className={`filters top-24 hidden self-start overflow-clip transition-all duration-300 md:sticky md:block ${isDesktopFilterVisible ? 'w-[232px] opacity-100 lg:w-[252px]' : 'w-0 -translate-x-full opacity-0'}`}
            >
              <div
                className={`relative max-h-[calc(100vh-7rem)] overflow-y-auto rounded-lg border border-gray-200 bg-white shadow-sm ${isDesktopFilterVisible ? 'block' : 'hidden'}`}
              >
                <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-gray-100 bg-white px-4 py-3.5">
                  <h2 className="text-lg font-bold text-[#1B2A4A]">{t('listings.filtersTitle')}</h2>
                  <button
                    type="button"
                    onClick={handleResetFilters}
                    className="text-sm font-medium text-[#3B6EA5] underline underline-offset-2 transition-colors hover:text-[#1B2A4A]"
                  >
                    {t('listings.clearAll', { defaultValue: 'Clear All' })}
                  </button>
                </div>
                <div className="px-4 pb-5 pt-3">{renderFilterControls(false)}</div>
              </div>
            </aside>

            <main className="min-w-0 space-y-2 lg:space-y-3">
              <div className="hidden px-0.5 lg:block">
                <p className="text-sm text-gray-600">{t('listings.subtitle')}</p>
              </div>
              <ListingTrustFilterBar
                value={trustFilter}
                onChange={setTrustFilter}
                className="px-0.5 lg:px-0"
              />

              {/* Mobile-optimized filters and sort bar - sticky on mobile */}
              <div className="sticky-filter-bar -mx-4 mb-2 px-4 py-2 md:static md:mx-0 md:border-none md:bg-transparent md:px-0 md:py-0">
                <div className="flex flex-col items-center justify-between gap-2 sm:flex-row md:gap-3">
                  <div className="flex w-full items-center gap-1.5 sm:w-auto">
                    <button
                      onClick={() => setIsDesktopFilterVisible(prev => !prev)}
                      className="hidden rounded-md bg-white p-1.5 transition-colors hover:bg-reride-off-white md:block dark:bg-brand-gray-700 dark:hover:bg-brand-gray-600"
                    >
                      <svg
                        xmlns="http://www.w3.org/2000/svg"
                        className="h-4 w-4"
                        viewBox="0 0 20 20"
                        fill="currentColor"
                      >
                        <path
                          fillRule="evenodd"
                          d="M3 3a1 1 0 011-1h12a1 1 0 011 1v3a1 1 0 01-.293.707L12 11.414V15a1 1 0 01-.293.707l-2 2A1 1 0 018 17v-5.586L3.293 6.707A1 1 0 013 6V3z"
                          clipRule="evenodd"
                        />
                      </svg>
                    </button>
                    <button
                      onClick={() => handleOpenFilterModal()}
                      className="native-button relative flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg bg-orange-500 p-2 text-white shadow-md transition-colors hover:bg-orange-600 active:opacity-80 md:hidden"
                      style={{ backgroundColor: '#FF6B35' }}
                      aria-label={`Open filters${activeFilterCount > 0 ? ` (${activeFilterCount} active)` : ''}`}
                    >
                      <svg
                        xmlns="http://www.w3.org/2000/svg"
                        className="h-5 w-5"
                        fill="currentColor"
                        viewBox="0 0 20 20"
                      >
                        <path
                          fillRule="evenodd"
                          d="M3 3a1 1 0 011-1h12a1 1 0 011 1v3a1 1 0 01-.293.707L12 11.414V15a1 1 0 01-.293.707l-2 2A1 1 0 018 17v-5.586L3.293 6.707A1 1 0 013 6V3z"
                          clipRule="evenodd"
                        />
                      </svg>
                      {activeFilterCount > 0 && (
                        <span className="absolute -right-1 -top-1 inline-flex h-4 min-w-[18px] items-center justify-center rounded-full border-2 border-white bg-red-500 px-1 text-xs font-bold leading-none text-white shadow-md">
                          {activeFilterCount}
                        </span>
                      )}
                    </button>
                    <p className="ml-1 flex-shrink-0 text-xs text-gray-600 dark:text-gray-400">
                      <span className="text-gray-500 dark:text-gray-400">
                        {t('listings.showing')}
                      </span>{' '}
                      <span className="font-bold text-gray-900">{paginatedVehicles.length}</span>{' '}
                      <span className="text-gray-500 dark:text-gray-400">{t('listings.of')}</span>{' '}
                      <span className="font-bold text-gray-900">
                        {Math.max(processedVehicles.length, catalogTotal ?? 0)}
                      </span>
                    </p>
                    {isBackgroundHydratingVehicles && (
                      <p className="ml-2 flex items-center gap-1 text-xs text-orange-600 dark:text-orange-400">
                        <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-orange-500" />
                        {t('listings.loadingMoreDesktop')}
                      </p>
                    )}
                  </div>
                  <div className="flex w-full items-center justify-between gap-2 sm:w-auto sm:justify-end lg:gap-3">
                    <div className="flex items-center rounded-md bg-reride-off-white p-0.5 dark:bg-brand-gray-700">
                      <button
                        title={t('listings.viewGrid')}
                        onClick={() => setViewMode('grid')}
                        className={`rounded p-1.5 transition-colors ${viewMode === 'grid' ? 'bg-white shadow' : 'text-reride-text hover:text-reride-text-dark dark:hover:text-brand-gray-200'}`}
                        style={viewMode === 'grid' ? { color: '#FF6B35' } : undefined}
                      >
                        <svg
                          xmlns="http://www.w3.org/2000/svg"
                          className="h-4 w-4"
                          viewBox="0 0 20 20"
                          fill="currentColor"
                        >
                          <path d="M5 3a2 2 0 00-2 2v2a2 2 0 002 2h2a2 2 0 002-2V5a2 2 0 00-2-2H5zM5 11a2 2 0 00-2 2v2a2 2 0 002 2h2a2 2 0 002-2v-2a2 2 0 00-2-2H5zM11 5a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V5zM11 13a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z" />
                        </svg>
                      </button>
                      <button
                        title={t('listings.viewList')}
                        onClick={() => setViewMode('tile')}
                        className={`rounded p-1.5 transition-colors ${viewMode === 'tile' ? 'bg-white shadow' : 'text-reride-text hover:text-reride-text-dark dark:hover:text-brand-gray-200'}`}
                        style={viewMode === 'tile' ? { color: '#FF6B35' } : undefined}
                      >
                        <svg
                          xmlns="http://www.w3.org/2000/svg"
                          className="h-4 w-4"
                          viewBox="0 0 20 20"
                          fill="currentColor"
                        >
                          <path d="M2 4a1 1 0 011-1h14a1 1 0 110 2H3a1 1 0 01-1-1zM2 9a1 1 0 011-1h14a1 1 0 110 2H3a1 1 0 01-1-1zM2 14a1 1 0 011-1h14a1 1 0 110 2H3a1 1 0 01-1-1z" />
                        </svg>
                      </button>
                    </div>
                    <select
                      value={sortOrder}
                      onChange={e => {
                        setSortOrder(e.target.value);
                        setCurrentPage(1);
                      }}
                      className={`${formElementClass} w-auto flex-shrink-0 px-2 py-1.5 text-xs lg:w-auto`}
                      style={{ fontSize: '13px' }}
                      aria-label={t('listings.sortLabel', { defaultValue: 'Sort listings' })}
                    >
                      {Object.entries(sortOptions).map(([key, value]) => (
                        <option key={key} value={key}>
                          {value}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              <div
                key={`vehicle-results-${sortOrder}`}
                className={
                  isMobileApp
                    ? 'flex flex-col gap-3'
                    : viewMode === 'grid'
                      ? 'grid grid-cols-2 gap-3 md:grid-cols-2 lg:grid-cols-3 lg:gap-4'
                      : 'flex flex-col gap-3 lg:gap-4'
                }
                data-testid="vehicle-results"
                data-sort={sortOrder}
                style={isMobileApp ? { paddingTop: '0.5rem' } : {}}
              >
                {isLoading ? (
                  Array.from({ length: 8 }).map((_, index) =>
                    isMobileApp ? (
                      <VehicleCardSkeleton key={index} />
                    ) : viewMode === 'grid' ? (
                      <VehicleCardSkeleton key={index} />
                    ) : (
                      <VehicleTileSkeleton key={index} />
                    )
                  )
                ) : paginatedVehicles.length > 0 ? (
                  <>
                    {!isMobileApp &&
                    viewMode === 'tile' &&
                    paginatedVehicles.length >= VIRTUALIZE_TILE_THRESHOLD ? (
                      <div className="col-span-full w-full">
                        <VirtualizedTileResults
                          vehicles={paginatedVehicles}
                          onSelectVehicle={onSelectVehicle}
                          onToggleCompare={onToggleCompare}
                          onToggleWishlist={onToggleWishlist}
                          comparisonList={comparisonList}
                          comparisonCategory={comparisonCategory}
                          wishlist={wishlist}
                          onViewSellerProfile={onViewSellerProfile}
                        />
                      </div>
                    ) : (
                      paginatedVehicles.map(vehicle => {
                        // Use MobileVehicleCard in mobile app mode
                        if (isMobileApp) {
                          return (
                            <MobileVehicleCard
                              key={vehicle.id}
                              vehicle={vehicle}
                              onSelect={onSelectVehicle}
                              onToggleWishlist={onToggleWishlist}
                              onToggleCompare={onToggleCompare}
                              isInWishlist={wishlist.includes(vehicle.id)}
                              isInCompare={comparisonList.includes(vehicle.id)}
                              isCompareDisabled={isCompareDisabledForVehicle(
                                vehicle,
                                comparisonList,
                                comparisonCategory
                              )}
                              showActions={true}
                            />
                          );
                        }

                        // Desktop mode
                        return viewMode === 'grid' ? (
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
                            dealLabel={dealLabelByVehicleId.get(vehicle.id)}
                          />
                        ) : (
                          <VehicleTile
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
                        );
                      })
                    )}
                    {/* Infinite scroll trigger */}
                    {hasMore && (
                      <div ref={loadMoreRef} className="col-span-full flex justify-center py-8">
                        {isLoadingMore ? (
                          <div className="flex items-center gap-3">
                            <div className="h-8 w-8 animate-spin rounded-full border-4 border-dashed border-orange-500"></div>
                            <span className="text-gray-600">
                              {t('listings.loadingMoreDesktop')}
                            </span>
                          </div>
                        ) : (
                          <div className="h-20" /> // Spacer for intersection observer
                        )}
                      </div>
                    )}
                    {/* Show total count */}
                    {!hasMore && processedVehicles.length > BASE_ITEMS_PER_PAGE && (
                      <div className="col-span-full py-4 text-center text-sm text-gray-600">
                        {t('listings.showingAll', { count: processedVehicles.length })}
                      </div>
                    )}
                  </>
                ) : (
                  <div className="col-span-full rounded-xl bg-white py-16 text-center shadow-soft-lg">
                    {showCatalogLoadError ? (
                      <>
                        <h3 className="text-xl font-semibold text-reride-text-dark dark:text-brand-gray-200">
                          {t('listings.loadErrorTitle')}
                        </h3>
                        <p className="mt-2 text-reride-text dark:text-reride-text">
                          {t('listings.loadErrorHint')}
                        </p>
                        <button
                          type="button"
                          onClick={() => void onRetryLoadVehicles?.()}
                          className="mt-4 rounded-xl px-5 py-2.5 font-semibold text-white transition-all hover:opacity-90"
                          style={{
                            background: 'linear-gradient(135deg, #FF6B35 0%, #FF8456 100%)',
                          }}
                        >
                          {t('listings.retry')}
                        </button>
                      </>
                    ) : (
                      <>
                        <h3 className="text-xl font-semibold text-reride-text-dark dark:text-brand-gray-200">
                          {t('listings.noVehiclesTitle')}
                        </h3>
                        <p className="mt-2 text-reride-text dark:text-reride-text">
                          {trustFilter
                            ? t('listings.noVehiclesTrustHint', {
                                defaultValue:
                                  'No listings match this trust filter. Try another filter or browse all vehicles.',
                              })
                            : selectedCity?.trim()
                              ? t('listings.noVehiclesCityHint', {
                                  city: selectedCity,
                                  defaultValue: `No cars match your filters in ${selectedCity}. Try clearing filters or browse all listings in this city.`,
                                })
                              : t('listings.noVehiclesHintDesktop')}
                        </p>
                      </>
                    )}
                  </div>
                )}
              </div>
            </main>
          </div>

          {/* Mobile web: bottom-sheet filter (not native app) */}
          {!isMobileApp && isFilterModalOpen && (
            <div
              className="animate-fade-in fixed inset-0 z-50 bg-black/50 lg:hidden"
              onClick={e => {
                if (e.target === e.currentTarget) {
                  handleCloseFilterModal();
                }
              }}
              onKeyDown={e => {
                if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  handleCloseFilterModal();
                }
              }}
              role="button"
              tabIndex={0}
              aria-label="Close filters overlay"
              style={{ backdropFilter: 'blur(4px)' }}
            >
              <div
                className="safe-bottom absolute bottom-0 left-0 right-0 flex h-[90vh] flex-col rounded-t-3xl bg-white shadow-2xl"
                style={{
                  animation: 'slideUp 0.3s cubic-bezier(0.4, 0.0, 0.2, 1)',
                }}
              >
                <div className="safe-top flex flex-shrink-0 items-center justify-between border-b border-gray-200 p-4">
                  <h2 className="text-xl font-bold text-gray-900">{t('listings.filtersTitle')}</h2>
                  <button
                    onClick={handleCloseFilterModal}
                    className="native-transition -mr-2 rounded-full p-2 text-gray-500 hover:bg-gray-100 hover:text-gray-700 active:opacity-70"
                    style={{ minWidth: '44px', minHeight: '44px' }}
                    aria-label="Close filters"
                  >
                    <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M6 18L18 6M6 6l12 12"
                      />
                    </svg>
                  </button>
                </div>
                <div className="native-scroll flex-grow overflow-y-auto p-4">
                  {renderFilterControls(true)}
                </div>
                <div className="safe-bottom flex flex-shrink-0 gap-3 border-t border-gray-200 bg-white p-4">
                  <button
                    onClick={handleResetTempFilters}
                    className="native-button native-button-secondary flex-1 py-3 font-semibold"
                  >
                    {t('listings.reset')}
                  </button>
                  <button
                    onClick={handleApplyFilters}
                    className="native-button native-button-primary flex-1 py-3 font-semibold"
                  >
                    {t('listings.applyFilters')}
                    {activeFilterCount > 0 && (
                      <span className="ml-2 rounded-full bg-white/30 px-2 py-0.5 text-xs font-bold text-white">
                        {activeFilterCount}
                      </span>
                    )}
                  </button>
                </div>
                <style>{`
                  .slider-thumb { -webkit-appearance: none; appearance: none; background-color: transparent; pointer-events: none; }
                  .slider-thumb::-webkit-slider-thumb { -webkit-appearance: none; appearance: none; width: 20px; height: 20px; background-color: var(--reride-orange); border: 3px solid var(--reride-white); box-shadow: 0 0 0 1px var(--reride-text-dark-light); border-radius: 50%; cursor: pointer; pointer-events: auto; transition: transform 0.2s ease-in-out, box-shadow 0.2s ease-in-out; }
                  html.dark .slider-thumb::-webkit-slider-thumb { border-color: var(--reride-text-dark-dark); box-shadow: 0 0 0 1px var(--reride-text-dark); }
                  .slider-thumb:hover::-webkit-slider-thumb, .slider-thumb:focus::-webkit-slider-thumb { transform: scale(1.15); box-shadow: 0 0 0 4px rgba(255, 107, 53, 0.1); }
                  .slider-thumb::-moz-range-thumb { width: 20px; height: 20px; background-color: var(--reride-orange); border: 3px solid var(--reride-white); box-shadow: 0 0 0 1px var(--reride-text-dark-light); border-radius: 50%; cursor: pointer; pointer-events: auto; transition: transform 0.2s ease-in-out, box-shadow 0.2s ease-in-out; }
                  html.dark .slider-thumb::-moz-range-thumb { border-color: var(--reride-text-dark-dark); box-shadow: 0 0 0 1px var(--reride-text-dark); }
                  .slider-thumb:hover::-moz-range-thumb, .slider-thumb:focus::-moz-range-thumb { transform: scale(1.15); box-shadow: 0 0 0 4px rgba(255, 107, 53, 0.1); }
                `}</style>
              </div>
            </div>
          )}

          {showCompareBanner && onOpenCompare && (
            <CompareListBanner
              count={comparisonList.length}
              comparisonCategory={comparisonCategory}
              onOpenCompare={onOpenCompare}
            />
          )}
        </div>
      </>
    );
  }
);

VehicleList.displayName = 'VehicleList';

export default VehicleList;
