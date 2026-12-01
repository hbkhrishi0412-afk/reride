import React from 'react';

export const VehicleCardSkeleton: React.FC = () => (
  <div className="animate-pulse overflow-hidden rounded-xl bg-white shadow-sm dark:bg-gray-800">
    <div className="aspect-[4/3] bg-gray-200 dark:bg-gray-700" />
    <div className="space-y-3 p-4">
      <div className="h-5 w-3/4 rounded bg-gray-200 dark:bg-gray-700" />
      <div className="h-4 w-1/2 rounded bg-gray-200 dark:bg-gray-700" />
      <div className="h-6 w-1/3 rounded bg-gray-200 dark:bg-gray-700" />
    </div>
  </div>
);

export default VehicleCardSkeleton;
