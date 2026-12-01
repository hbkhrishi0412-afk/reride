import * as React from 'react';

const VehicleCardSkeleton: React.FC = () => (
  <div className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
    <div className="relative aspect-[4/3] animate-pulse bg-gradient-to-br from-gray-200 via-gray-100 to-gray-200" />
    <div className="space-y-3 p-4">
      <div className="flex items-start justify-between">
        <div className="flex-1 space-y-2">
          <div className="h-5 w-3/4 animate-pulse rounded-lg bg-gray-200" />
          <div className="h-4 w-1/2 animate-pulse rounded-lg bg-gray-100" />
        </div>
        <div className="h-6 w-20 animate-pulse rounded-lg bg-gray-100" />
      </div>
      <div className="flex gap-2 pt-2">
        <div className="h-6 w-16 animate-pulse rounded-full bg-gray-100" />
        <div className="h-6 w-20 animate-pulse rounded-full bg-gray-100" />
        <div className="h-6 w-14 animate-pulse rounded-full bg-gray-100" />
      </div>
    </div>
  </div>
);

const StatsCardSkeleton: React.FC = () => (
  <div className="rounded-xl border border-gray-100 bg-white p-5 shadow-sm">
    <div className="flex items-center gap-4">
      <div className="h-12 w-12 animate-pulse rounded-xl bg-gray-200" />
      <div className="flex-1 space-y-2">
        <div className="h-4 w-20 animate-pulse rounded bg-gray-100" />
        <div className="h-6 w-12 animate-pulse rounded bg-gray-200" />
      </div>
    </div>
  </div>
);

/** Lightweight content-area skeleton while lazy Home / listings chunks load. */
export const HomeContentSkeleton: React.FC = () => (
  <div className="min-h-[calc(100vh-140px)] bg-gray-50" aria-busy="true" aria-label="Loading">
    <div className="container mx-auto space-y-8 px-4 py-8">
      <div className="flex items-center justify-between">
        <div className="h-7 w-48 animate-pulse rounded-lg bg-gray-200" />
        <div className="h-9 w-28 animate-pulse rounded-lg bg-gray-100" />
      </div>
      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 xl:grid-cols-3">
        {[...Array(3)].map((_, i) => (
          <VehicleCardSkeleton key={i} />
        ))}
      </div>
    </div>
  </div>
);

/** Content-area skeleton for listing pages — no fake header (real Header is already rendered). */
export const ListingsPageSkeleton: React.FC = () => (
  <div
    className="min-h-[calc(100vh-140px)] bg-gray-50"
    aria-busy="true"
    aria-label="Loading listings"
  >
    <div className="container mx-auto px-4 py-6 lg:py-8">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[280px_1fr] lg:gap-8">
        <aside className="hidden lg:block">
          <div className="sticky top-24 space-y-4 rounded-2xl border border-gray-100 bg-white p-6 shadow-sm">
            <div className="h-5 w-24 animate-pulse rounded bg-gray-200" />
            {[...Array(5)].map((_, i) => (
              <div
                key={i}
                className="h-4 animate-pulse rounded bg-gray-100"
                style={{ width: `${85 - i * 8}%` }}
              />
            ))}
          </div>
        </aside>
        <div>
          <div className="mb-6 flex items-center justify-between">
            <div className="h-6 w-48 animate-pulse rounded-lg bg-gray-200" />
            <div className="h-9 w-32 animate-pulse rounded-lg bg-gray-100" />
          </div>
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 xl:grid-cols-3">
            {[...Array(6)].map((_, i) => (
              <VehicleCardSkeleton key={i} />
            ))}
          </div>
        </div>
      </div>
    </div>
  </div>
);

export const DashboardSkeleton: React.FC = () => (
  <div className="min-h-screen bg-gray-50">
    <div className="bg-gradient-to-r from-orange-500 to-orange-400 px-6 py-8">
      <div className="mx-auto max-w-7xl">
        <div className="flex items-center justify-between">
          <div className="space-y-2">
            <div className="h-8 w-48 animate-pulse rounded-lg bg-white/30" />
            <div className="h-4 w-32 animate-pulse rounded-lg bg-white/20" />
          </div>
          <div className="h-10 w-32 animate-pulse rounded-lg bg-white/30" />
        </div>
      </div>
    </div>
    <div className="mx-auto max-w-7xl px-6 py-6">
      <div className="mb-8 grid grid-cols-2 gap-4 md:grid-cols-4">
        {[...Array(4)].map((_, i) => (
          <StatsCardSkeleton key={i} />
        ))}
      </div>
      <div className="mb-6 flex items-center justify-between">
        <div className="h-7 w-40 animate-pulse rounded-lg bg-gray-200" />
        <div className="h-9 w-28 animate-pulse rounded-lg bg-gray-100" />
      </div>
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
        {[...Array(6)].map((_, i) => (
          <VehicleCardSkeleton key={i} />
        ))}
      </div>
    </div>
    <div className="fixed bottom-6 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-full border border-gray-200 bg-white px-5 py-3 shadow-lg">
      <div className="h-5 w-5 animate-spin rounded-full border-2 border-gray-300 border-t-gray-600" />
      <span className="text-sm font-medium text-gray-600">Loading your dashboard...</span>
    </div>
  </div>
);

export const MobileDashboardSkeleton: React.FC = () => (
  <div className="min-h-screen bg-gray-50 pb-20">
    <div className="rounded-b-3xl bg-gradient-to-r from-orange-500 to-orange-400 px-4 py-6">
      <div className="mb-4 flex items-center gap-3">
        <div className="h-14 w-14 animate-pulse rounded-full bg-white/30" />
        <div className="flex-1 space-y-2">
          <div className="h-5 w-32 animate-pulse rounded-lg bg-white/30" />
          <div className="h-4 w-24 animate-pulse rounded-lg bg-white/20" />
        </div>
      </div>
      <div className="mt-4 grid grid-cols-3 gap-3">
        {[...Array(3)].map((_, i) => (
          <div key={i} className="rounded-xl bg-white/20 p-3 text-center">
            <div className="mx-auto mb-1 h-6 w-8 animate-pulse rounded bg-white/30" />
            <div className="mx-auto h-3 w-12 animate-pulse rounded bg-white/20" />
          </div>
        ))}
      </div>
    </div>
    <div className="space-y-4 px-4 py-4">
      <div className="flex gap-3">
        <div className="h-12 flex-1 animate-pulse rounded-xl bg-gray-200" />
        <div className="h-12 flex-1 animate-pulse rounded-xl bg-gray-200" />
      </div>
      <div className="mt-6 space-y-4">
        {[...Array(3)].map((_, i) => (
          <div key={i} className="overflow-hidden rounded-2xl bg-white shadow-sm">
            <div className="aspect-[16/9] animate-pulse bg-gradient-to-br from-gray-200 via-gray-100 to-gray-200" />
            <div className="space-y-3 p-4">
              <div className="flex items-start justify-between">
                <div className="flex-1 space-y-2">
                  <div className="h-5 w-3/4 animate-pulse rounded-lg bg-gray-200" />
                  <div className="h-4 w-1/2 animate-pulse rounded-lg bg-gray-100" />
                </div>
                <div className="h-6 w-20 animate-pulse rounded-lg bg-gray-100" />
              </div>
              <div className="flex gap-2">
                <div className="h-6 w-16 animate-pulse rounded-full bg-gray-100" />
                <div className="h-6 w-20 animate-pulse rounded-full bg-gray-100" />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
    <div className="fixed bottom-24 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full border border-gray-200 bg-white px-4 py-2.5 shadow-lg">
      <div className="h-4 w-4 animate-spin rounded-full border-2 border-gray-300 border-t-gray-600" />
      <span className="text-sm font-medium text-gray-600">Loading...</span>
    </div>
  </div>
);

export const LoadingSpinner: React.FC = () => <HomeContentSkeleton />;
