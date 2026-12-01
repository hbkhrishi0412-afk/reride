import React from 'react';
import { useTranslation } from 'react-i18next';
import type { VehicleCategory } from '../../types';
import { HOME_CATEGORY_COLOR } from '../../constants/homeDiscovery';
import VehicleCategoryIcon from '../VehicleCategoryIcon';

export type HomeCategoryTile = {
  id: VehicleCategory;
  name: string;
  count: number;
};

interface HomeCategoryTilesProps {
  categories: HomeCategoryTile[];
  onSelectCategory: (category: VehicleCategory) => void;
  variant?: 'desktop' | 'mobile';
}

export const HomeCategoryTiles: React.FC<HomeCategoryTilesProps> = ({
  categories,
  onSelectCategory,
  variant = 'desktop',
}) => {
  const { t } = useTranslation();
  const isMobile = variant === 'mobile';

  return (
    <div
      className={
        isMobile
          ? 'scrollbar-hide -mx-1 flex snap-x snap-mandatory scroll-pl-1 gap-3 overflow-x-auto px-1 pb-2'
          : 'grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 md:gap-5 lg:grid-cols-5'
      }
    >
      {categories.map(category => {
        const hasVehicles = category.count > 0;
        return (
          <button
            key={category.id}
            type="button"
            onClick={() => onSelectCategory(category.id)}
            className={`vc-tile group relative flex flex-col items-center gap-2.5 rounded-2xl border border-stone-100 bg-white shadow-sm transition-all duration-200 hover:shadow-md active:scale-95 ${
              isMobile ? 'w-[112px] flex-shrink-0 snap-start p-3' : 'p-5 hover:-translate-y-0.5'
            }`}
            style={{ minHeight: isMobile ? 96 : 160 }}
          >
            <div
              className={`vc-plate relative ${isMobile ? 'h-11 w-11 rounded-xl' : 'h-16 w-16 rounded-2xl'} bg-gradient-to-br ${HOME_CATEGORY_COLOR[category.id]} flex items-center justify-center`}
            >
              <VehicleCategoryIcon
                category={category.id}
                className={`relative z-10 ${isMobile ? 'h-9 w-9' : 'h-12 w-12'} drop-shadow-sm`}
              />
            </div>
            <span
              className={`${isMobile ? 'text-[11px]' : 'text-[14px]'} text-center font-bold leading-tight text-stone-900`}
            >
              {category.name}
            </span>
            <div
              className={`flex items-center justify-center rounded-full px-2 py-0.5 ${isMobile ? 'text-[10px]' : 'text-[11px]'} font-semibold ${
                hasVehicles ? 'bg-orange-50 text-orange-700' : 'bg-stone-100 text-stone-500'
              }`}
            >
              <span>{category.count}</span>
              <span className="ml-0.5">{t('mobile.home.carsSuffix')}</span>
            </div>
          </button>
        );
      })}
    </div>
  );
};

export default HomeCategoryTiles;
