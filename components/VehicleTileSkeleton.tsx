import React from 'react';

const VehicleTileSkeleton: React.FC = () => (
  <div className="flex overflow-hidden rounded-xl bg-white shadow-soft">
    <div className="h-full w-32 flex-shrink-0 animate-pulse bg-reride-light-gray sm:w-48 dark:bg-brand-gray-700"></div>
    <div className="flex flex-grow flex-col p-4">
      <div className="flex items-start justify-between">
        <div className="mb-2 h-5 w-3/5 animate-pulse rounded bg-reride-light-gray sm:h-6 dark:bg-brand-gray-700"></div>
        <div className="mb-2 h-5 w-1/5 animate-pulse rounded bg-reride-light-gray sm:h-6 dark:bg-brand-gray-700"></div>
      </div>
      <div className="mb-4 h-3 w-1/3 animate-pulse rounded bg-reride-light-gray sm:h-4 dark:bg-brand-gray-700"></div>
      <div className="grid flex-grow grid-cols-2 gap-2 sm:grid-cols-3">
        <div className="h-4 w-full animate-pulse rounded bg-reride-light-gray dark:bg-brand-gray-700"></div>
        <div className="h-4 w-full animate-pulse rounded bg-reride-light-gray dark:bg-brand-gray-700"></div>
        <div className="h-4 w-full animate-pulse rounded bg-reride-light-gray dark:bg-brand-gray-700"></div>
        <div className="h-4 w-full animate-pulse rounded bg-reride-light-gray dark:bg-brand-gray-700"></div>
        <div className="h-4 w-full animate-pulse rounded bg-reride-light-gray dark:bg-brand-gray-700"></div>
        <div className="h-4 w-full animate-pulse rounded bg-reride-light-gray dark:bg-brand-gray-700"></div>
      </div>
      <div className="mt-4 flex items-end justify-between">
        <div className="h-6 w-2/5 animate-pulse rounded bg-reride-light-gray sm:h-7 dark:bg-brand-gray-700"></div>
        <div className="flex gap-2">
          <div className="h-8 w-8 animate-pulse rounded-full bg-reride-light-gray dark:bg-brand-gray-700"></div>
          <div className="h-8 w-8 animate-pulse rounded-full bg-reride-light-gray dark:bg-brand-gray-700"></div>
        </div>
      </div>
    </div>
  </div>
);

export default VehicleTileSkeleton;
