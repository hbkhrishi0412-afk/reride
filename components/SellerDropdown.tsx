import React, { useState, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Vehicle } from '../types';
import { useIsMdUp } from '../hooks/useIsMdUp';
import { CITY_MAPPING, getDisplayNameForCity } from '../utils/cityMapping';

interface SellerDropdownProps {
  allVehicles: Vehicle[];
  onCitySelect: (city: string) => void;
  onSellOnline: () => void;
  onSellScrapCar: () => void;
}

const TIER1_CITY_ORDER = Object.keys(CITY_MAPPING);

const SellerDropdown: React.FC<SellerDropdownProps> = ({ 
  allVehicles, 
  onCitySelect, 
  onSellOnline, 
  onSellScrapCar 
}) => {
  const { t } = useTranslation();
  const isMdUp = useIsMdUp();
  const [isOpen, setIsOpen] = useState(false);
  const openedByHoverAtRef = useRef(0);
  const [cities, setCities] = useState<string[]>([]);

  // Extract Tier-1 cities from live vehicle data (auto-updates as inventory changes)
  useEffect(() => {
    const uniqueCityNames = Array.from(
      new Set(
        allVehicles
          .filter(vehicle => vehicle.status === 'published' && vehicle.city)
          .map(vehicle => vehicle.city!)
      )
    );

    const displayNames = uniqueCityNames.map(city => getDisplayNameForCity(city));
    const uniqueDisplayNames = Array.from(new Set(displayNames));

    const tier1Cities = TIER1_CITY_ORDER.filter(city =>
      uniqueDisplayNames.includes(city)
    );

    setCities(tier1Cities);
  }, [allVehicles]);

  const handleCityClick = (city: string) => {
    onCitySelect(city);
    setIsOpen(false);
  };

  const handleSellOnlineClick = () => {
    onSellOnline();
    setIsOpen(false);
  };

  const handleScrapCarClick = () => {
    onSellScrapCar();
    setIsOpen(false);
  };

  // Split cities into two columns
  const midPoint = Math.ceil(cities.length / 2);
  const leftColumnCities = cities.slice(0, midPoint);
  const rightColumnCities = cities.slice(midPoint);

  return (
    <div
      className="relative"
      onMouseEnter={isMdUp ? () => {
        if (!isOpen) openedByHoverAtRef.current = Date.now();
        setIsOpen(true);
      } : undefined}
      onMouseLeave={isMdUp ? () => setIsOpen(false) : undefined}
    >
      <button
        type="button"
        onClick={() => {
          if (isOpen && Date.now() - openedByHoverAtRef.current < 350) return;
          setIsOpen((o) => !o);
        }}
        className="inline-flex h-10 shrink-0 items-center gap-1 whitespace-nowrap rounded-xl px-4 text-[15px] font-semibold text-gray-700 transition-all duration-300 hover:-translate-y-0.5 hover:bg-gradient-to-r hover:from-blue-50 hover:to-purple-50 hover:text-blue-600"
        aria-expanded={isOpen}
        aria-haspopup="true"
      >
        {t('nav.sellCar')}
        <svg 
          className={`w-4 h-4 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`} 
          fill="none" 
          stroke="currentColor" 
          viewBox="0 0 24 24"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {isOpen && (
        <>
          {!isMdUp && (
            <div 
              className="fixed inset-0 z-10" 
              onClick={() => setIsOpen(false)}
            />
          )}

          <div
            className="absolute top-full left-0 z-20 pt-1"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-96 bg-gradient-to-br from-purple-900 to-purple-800 rounded-xl shadow-2xl border border-purple-700 overflow-hidden">
            <div className="p-4">
              <div className="grid grid-cols-2 gap-4">
                {/* Left Column */}
                <div className="space-y-2">
                  <button
                    onClick={handleSellOnlineClick}
                    className="w-full text-left px-3 py-2 text-white font-semibold hover:bg-purple-700 rounded-lg transition-colors duration-200 flex items-center justify-between"
                  >
                    {t('nav.sellDropdown.sellOnline')}
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                    </svg>
                  </button>
                  
                  {leftColumnCities.map((city) => (
                    <button
                      key={city}
                      onClick={() => handleCityClick(city)}
                      className="w-full text-left px-3 py-2 text-white hover:bg-purple-700 rounded-lg transition-colors duration-200 flex items-center justify-between"
                    >
                      {t('nav.sellDropdown.sellInCity', { city })}
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                      </svg>
                    </button>
                  ))}
                </div>

                {/* Right Column */}
                <div className="space-y-2">
                  {rightColumnCities.map((city) => (
                    <button
                      key={city}
                      onClick={() => handleCityClick(city)}
                      className="w-full text-left px-3 py-2 text-white hover:bg-purple-700 rounded-lg transition-colors duration-200 flex items-center justify-between"
                    >
                      {t('nav.sellDropdown.sellInCity', { city })}
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                      </svg>
                    </button>
                  ))}
                  
                  {/* Scrap Car Option */}
                  <button
                    onClick={handleScrapCarClick}
                    className="w-full text-left px-3 py-2 text-white hover:bg-purple-700 rounded-lg transition-colors duration-200 flex items-center justify-between"
                  >
                    {t('nav.sellDropdown.scrapCar')}
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                    </svg>
                  </button>
                </div>
              </div>
            </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};

export default SellerDropdown;
