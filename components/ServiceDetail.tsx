import React, { useState, useEffect } from 'react';
import { View as ViewEnum } from '../types';
import {
  fetchServices,
  getServicePricing,
  fallbackPricing,
} from '../services/servicePricingService';
import { supportTelHref } from '../utils/whatsappShare.js';
import AutoT from './AutoT';
import { useAutoT } from '../hooks/useAutoT';
import { useTranslatedText, useTranslatedArray } from '../hooks/useTranslatedText';

interface ServiceDetailProps {
  onNavigate?: (view: ViewEnum) => void;
  onBack?: () => void;
}

interface Service {
  title: string;
  description: string;
  services: string[];
  benefits: string;
  icon: React.ReactNode;
  pricing?: {
    basePrice: number;
    priceRange?: string;
    customQuote?: boolean;
  };
}

const getServiceIcon = (title: string): React.ReactNode => {
  const icons: Record<string, React.ReactNode> = {
    'Car Diagnostics': (
      <svg className="h-8 w-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2}
          d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
        />
      </svg>
    ),
    'Engine Maintenance & Repairs': (
      <svg className="h-8 w-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2}
          d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"
        />
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2}
          d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
        />
      </svg>
    ),
    'Car AC Servicing': (
      <svg className="h-8 w-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2}
          d="M3 15a4 4 0 004 4h9a5 5 0 10-.1-9.999 5.002 5.002 0 10-9.78 2.096A4.001 4.001 0 003 15z"
        />
      </svg>
    ),
    'Interior Deep Cleaning': (
      <svg className="h-8 w-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2}
          d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4"
        />
      </svg>
    ),
    'Wheel Alignment & Balancing': (
      <svg className="h-8 w-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2}
          d="M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-9-9m9 9c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9m-9 9a9 9 0 019-9"
        />
      </svg>
    ),
    'Periodic Services': (
      <svg className="h-8 w-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2}
          d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"
        />
      </svg>
    ),
    'Clutch & Suspension': (
      <svg className="h-8 w-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2}
          d="M9 3v2m6-2v2M9 19v2m6-2v2M5 9H3m2 6H3m18-6h-2m2 6h-2M7 19h10a2 2 0 002-2V7a2 2 0 00-2-2H7a2 2 0 00-2 2v10a2 2 0 002 2zM9 9h6v6H9V9z"
        />
      </svg>
    ),
    'Denting & Painting': (
      <svg className="h-8 w-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2}
          d="M7 21a4 4 0 01-4-4V5a2 2 0 012-2h4a2 2 0 012 2v12a4 4 0 01-4 4zm0 0h12a2 2 0 002-2v-4a2 2 0 00-2-2h-2.343M11 7.343l1.657-1.657a2 2 0 012.828 0l2.829 2.829a2 2 0 010 2.828l-8.486 8.485M7 17h.01"
        />
      </svg>
    ),
  };
  return icons[title] || null;
};

// Service data definitions
const serviceDefinitions: Record<string, Omit<Service, 'icon'>> = {
  'Car Diagnostics': {
    title: 'Car Diagnostics',
    description:
      "Advanced diagnostic scanning to find issues with your vehicle's engine, electronics, battery, ABS, and more. Particularly valuable for regular city driving with heavy traffic and speed breakers.",
    services: [
      'Advanced diagnostic scanning',
      'Engine diagnostics',
      'Electronics system check',
      'Battery health analysis',
      'ABS system inspection',
      'Complete car health scanning',
      'Detailed diagnostic report',
      'Early issue identification',
    ],
    benefits:
      'Find issues early before they turn into major problems. Information from the scan is accompanied by a detailed report to help you rectify issues identified early on.',
  },
  'Engine Maintenance & Repairs': {
    title: 'Engine Maintenance & Repairs',
    description:
      "Engine wear is unavoidable, especially with frequent city driving. Over time, heat, traffic, and dirt intake can affect your car's performance. Keep your engine running at its highest performance.",
    services: [
      'Engine oil and filter change',
      'Air filter clean',
      'Fuel filter clean',
      'Spark plug inspection',
      'Cooling system check',
      'Engine performance optimization',
      'Genuine parts replacement',
      'Complete engine health check',
    ],
    benefits:
      'Not just a standard procedure, but part of the necessary effort to get your car operating smoothly and efficiently given city driving conditions.',
  },
  'Car AC Servicing': {
    title: 'Car AC Servicing',
    description:
      'With rising humidity and prolonged idling in traffic, especially near tech parks, many drivers notice their ACs taking longer to cool or emit unpleasant smells. Complete AC servicing ensures reliable performance.',
    services: [
      'Refrigerant refill',
      'Compressor check',
      'Blower check',
      'Cabin filter cleaning',
      'Condenser inspection',
      'Condenser flushing',
      'AC system diagnostics',
      'Cooling efficiency test',
    ],
    benefits:
      "We don't just refill gas and call it AC repair. We conduct thorough AC maintenance and check the entire cooling system so your AC performs reliably, whether you're driving in peak heat or heavy monsoon humidity.",
  },
  'Interior Deep Cleaning': {
    title: 'Interior Deep Cleaning',
    description:
      'Construction dust, wet shoes during monsoon, takeout meals during late-night drives - car interiors get dirty quickly. Over time, this leads to more than just a dusty dashboard; it affects hygiene and comfort too.',
    services: [
      'Upholstery vacuuming and shampooing',
      'Dashboard and console sanitisation',
      'Floor mat and carpet washing',
      'Roof lining cleaning',
      'Side panel cleaning',
      'Complete interior sanitization',
      'Odor removal',
      'Leather conditioning (if applicable)',
    ],
    benefits:
      "Whether you're a daily commuter, a cab driver, or a weekend explorer, clean interiors help you enjoy your time on the road while preserving your car's value.",
  },
  'Wheel Alignment & Balancing': {
    title: 'Wheel Alignment & Balancing',
    description:
      'Speed bumps, uneven layouts, and potholes can throw your wheel alignment off without you noticing, until your steering starts pulling or your tyres wear unevenly.',
    services: [
      'Factory-spec wheel alignment',
      'Digital tyre balancing',
      'Suspension inspection',
      'Steering inspection',
      'Tyre rotation',
      'Tyre pressure check',
      'Wheel bearing check',
      'Complete wheel health assessment',
    ],
    benefits:
      "You'll notice the difference in stability, fuel efficiency, and driving comfort almost immediately, especially if you drive longer routes often.",
  },
  'Periodic Services': {
    title: 'Periodic Services',
    description:
      'OEM recommended service schedules with genuine parts, fluids and multi-point inspection to keep your car running smoothly and efficiently.',
    services: [
      'Engine oil change',
      'Oil filter replacement',
      'Air filter replacement',
      'Fuel filter replacement',
      'Coolant top-up',
      'Brake fluid check',
      'Power steering fluid check',
      '25-point safety check',
      'Battery health check',
      'Tyre inspection',
    ],
    benefits:
      'Regular servicing ensures that your car runs smoothly, reduces the risk of breakdowns, improves fuel efficiency, and prolongs the lifespan of your vehicle.',
  },
  'Clutch & Suspension': {
    title: 'Clutch & Suspension',
    description:
      'Expert repair and replacement services for clutch and suspension systems to ensure smooth driving experience and vehicle stability.',
    services: [
      'Clutch plate replacement',
      'Clutch cable adjustment',
      'Suspension shock absorber replacement',
      'Suspension spring check',
      'Strut replacement',
      'Bush replacement',
      'Complete suspension overhaul',
      'Ride quality optimization',
    ],
    benefits:
      'Proper clutch and suspension maintenance ensures smooth gear shifting, better ride comfort, and improved vehicle handling.',
  },
  'Denting & Painting': {
    title: 'Denting & Painting',
    description:
      'Professional body repair and paint jobs with color match guarantee and high-gloss finish. Panel repair & repaint with ceramic & PPF options.',
    services: [
      'Dent removal',
      'Panel repair',
      'Color matching',
      'Complete repaint',
      'Scratch removal',
      'Rust treatment',
      'Ceramic coating',
      'PPF (Paint Protection Film)',
      'High-gloss finish',
    ],
    benefits:
      "Restore your car's appearance with professional body repair and paint jobs. Color match guarantee ensures your car looks as good as new.",
  },
};

const ServiceDetail: React.FC<ServiceDetailProps> = ({ onNavigate, onBack }) => {
  const supportTel = supportTelHref();
  const loadingText = useAutoT('serviceDetail.loading');
  const [selectedService, setSelectedService] = useState<Service | null>(null);
  const [servicePricingData, setServicePricingData] = useState<Record<string, Service['pricing']>>(
    {}
  );
  const [, setLoadingPricing] = useState(true);

  const translatedTitle = useTranslatedText(selectedService?.title);
  const translatedDescription = useTranslatedText(selectedService?.description);
  const translatedBenefits = useTranslatedText(selectedService?.benefits);
  const translatedServices = useTranslatedArray(selectedService?.services ?? []);

  // Fetch services pricing from Supabase
  useEffect(() => {
    const loadPricing = async () => {
      try {
        await fetchServices();
        // Build pricing map from fetched services
        const pricingMap: Record<string, Service['pricing']> = {};
        const serviceTitles = [
          'Car Diagnostics',
          'Engine Maintenance & Repairs',
          'Car AC Servicing',
          'Interior Deep Cleaning',
          'Wheel Alignment & Balancing',
          'Periodic Services',
        ];

        serviceTitles.forEach(title => {
          const pricing = getServicePricing(title);
          if (pricing) {
            pricingMap[title] = {
              basePrice: pricing.base_price,
              priceRange:
                pricing.price_range ||
                `₹${pricing.min_price.toLocaleString()} - ₹${pricing.max_price.toLocaleString()}`,
            };
          } else {
            // Use fallback if not found
            pricingMap[title] = fallbackPricing[title] || {
              basePrice: 0,
              priceRange: 'Contact for quote',
            };
          }
        });

        // Add hardcoded services that might not be in Supabase
        pricingMap['Clutch & Suspension'] = {
          basePrice: 3499,
          priceRange: '₹3,499 - ₹7,999',
          customQuote: true,
        };
        pricingMap['Denting & Painting'] = {
          basePrice: 0,
          customQuote: true,
        };

        setServicePricingData(pricingMap);
      } catch (error) {
        console.error('Error loading pricing:', error);
        // Use fallback pricing on error
        const fallback: Record<string, Service['pricing']> = {
          'Car Diagnostics': fallbackPricing['Car Diagnostics'],
          'Engine Maintenance & Repairs': fallbackPricing['Engine Maintenance & Repairs'],
          'Car AC Servicing': fallbackPricing['Car AC Servicing'],
          'Interior Deep Cleaning': fallbackPricing['Interior Deep Cleaning'],
          'Wheel Alignment & Balancing': fallbackPricing['Wheel Alignment & Balancing'],
          'Periodic Services': fallbackPricing['Periodic Services'],
          'Clutch & Suspension': {
            basePrice: 3499,
            priceRange: '₹3,499 - ₹7,999',
            customQuote: true,
          },
          'Denting & Painting': {
            basePrice: 0,
            customQuote: true,
          },
        };
        setServicePricingData(fallback);
      } finally {
        setLoadingPricing(false);
      }
    };

    loadPricing();
  }, []);

  useEffect(() => {
    // Get service title from sessionStorage
    const serviceData = sessionStorage.getItem('selectedService');
    if (serviceData) {
      try {
        const { title } = JSON.parse(serviceData);
        // Look up the service definition and add the icon
        const serviceDef = serviceDefinitions[title];
        if (serviceDef) {
          setSelectedService({
            ...serviceDef,
            icon: getServiceIcon(title),
          });
        } else {
          console.error('Service not found:', title);
          onBack?.();
        }
      } catch (error) {
        console.error('Failed to parse service data:', error);
        // Fallback: navigate back if data is invalid
        onBack?.();
      }
    } else {
      // No service selected, go back
      onBack?.();
    }
  }, [onBack]);

  const handleAddToCart = () => {
    if (!selectedService) return;

    const serviceId = `pkg-${selectedService.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
    sessionStorage.setItem(
      'service_cart_prefill',
      JSON.stringify({
        serviceId,
        serviceName: selectedService.title,
      })
    );

    onNavigate?.(ViewEnum.SERVICE_CART);
  };

  const handleBookNow = () => {
    handleAddToCart();
  };

  if (!selectedService) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50 dark:bg-gray-900">
        <div className="text-center">
          <div className="mx-auto mb-4 h-12 w-12 animate-spin rounded-full border-b-2 border-blue-600"></div>
          <p className="text-gray-600 dark:text-gray-400" data-no-translate>
            {loadingText}
          </p>
        </div>
      </div>
    );
  }

  const pricing = servicePricingData[selectedService.title] || { basePrice: 0, customQuote: true };
  const estimatedPriceRange =
    pricing.priceRange && pricing.priceRange !== 'Contact for quote'
      ? pricing.priceRange
      : undefined;

  return (
    <div className="lg:pb-safe min-h-screen bg-gray-50 pb-24 dark:bg-gray-900">
      {/* Back Button */}
      <div className="mx-auto max-w-7xl px-4 pt-4 sm:px-6 sm:pt-8 lg:px-8">
        <button
          onClick={onBack}
          className="mb-4 flex min-h-[44px] touch-manipulation items-center gap-2 text-gray-600 transition-colors hover:text-gray-900 sm:mb-6 dark:text-gray-400 dark:hover:text-white"
        >
          <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M15 19l-7-7 7-7"
            />
          </svg>
          <span className="text-sm font-semibold sm:text-base">
            <AutoT i18nKey="serviceDetail.back" />
          </span>
        </button>
      </div>

      {/* Hero Section */}
      <section className="bg-gradient-to-br from-blue-700 via-indigo-700 to-purple-700 py-8 text-white sm:py-12">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:gap-6">
            <div className="flex h-16 w-16 flex-shrink-0 items-center justify-center rounded-xl bg-white/20 text-white backdrop-blur-sm sm:h-20 sm:w-20">
              {selectedService.icon}
            </div>
            <div className="min-w-0 flex-1">
              <h1
                className="mb-2 break-words text-2xl font-black sm:text-4xl md:text-5xl"
                data-no-translate
              >
                {translatedTitle}
              </h1>
              <p
                className="max-w-3xl break-words text-base text-white/90 sm:text-xl"
                data-no-translate
              >
                {translatedDescription}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Main Content */}
      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-12 lg:px-8">
        <div className="grid grid-cols-1 gap-4 sm:gap-8 lg:grid-cols-3">
          {/* Left Column - Service Details */}
          <div className="space-y-6 lg:col-span-2">
            {/* Services Included */}
            <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-lg sm:p-8 dark:border-gray-700 dark:bg-gray-800">
              <h2 className="mb-4 text-xl font-black text-gray-900 sm:mb-6 sm:text-2xl dark:text-white">
                <AutoT i18nKey="serviceDetail.included.title" />
              </h2>
              <div className="grid grid-cols-1 gap-3 sm:gap-4 md:grid-cols-2">
                {translatedServices.map((service, index) => (
                  <div
                    key={index}
                    className="flex w-full items-start gap-3 rounded-lg border border-gray-200 p-3 dark:border-gray-700"
                  >
                    <div className="flex flex-1 items-center justify-between gap-2">
                      <span
                        className="font-medium text-gray-700 dark:text-gray-300"
                        data-no-translate
                      >
                        {service}
                      </span>
                      <span className="text-xs font-semibold text-blue-700 dark:text-blue-300">
                        <AutoT i18nKey="serviceDetail.included.atCheckout" />
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Benefits */}
            <div className="rounded-2xl border border-gray-200 bg-gradient-to-br from-blue-50 to-purple-50 p-4 shadow-lg sm:p-8 dark:border-gray-700 dark:from-gray-800 dark:to-gray-900">
              <h2 className="mb-3 text-xl font-black text-gray-900 sm:mb-4 sm:text-2xl dark:text-white">
                <AutoT i18nKey="serviceDetail.why.title" />
              </h2>
              <p
                className="text-base leading-relaxed text-gray-700 sm:text-lg dark:text-gray-300"
                data-no-translate
              >
                {translatedBenefits}
              </p>
            </div>

            {/* Service Quality Features */}
            <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-lg sm:p-8 dark:border-gray-700 dark:bg-gray-800">
              <h2 className="mb-4 text-xl font-black text-gray-900 sm:mb-6 sm:text-2xl dark:text-white">
                <AutoT i18nKey="serviceDetail.quality.title" />
              </h2>
              <div className="grid grid-cols-1 gap-4 sm:gap-6 md:grid-cols-2">
                <div className="flex items-start gap-3">
                  <svg
                    className="mt-1 h-6 w-6 flex-shrink-0 text-blue-600 dark:text-blue-400"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"
                    />
                  </svg>
                  <div>
                    <p className="font-bold text-gray-900 dark:text-white">
                      <AutoT i18nKey="serviceDetail.quality.oem.title" />
                    </p>
                    <p className="text-sm text-gray-600 dark:text-gray-400">
                      <AutoT i18nKey="serviceDetail.quality.oem.desc" />
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <svg
                    className="mt-1 h-6 w-6 flex-shrink-0 text-blue-600 dark:text-blue-400"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
                    />
                  </svg>
                  <div>
                    <p className="font-bold text-gray-900 dark:text-white">
                      <AutoT i18nKey="serviceDetail.quality.warranty.title" />
                    </p>
                    <p className="text-sm text-gray-600 dark:text-gray-400">
                      <AutoT i18nKey="serviceDetail.quality.warranty.desc" />
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <svg
                    className="mt-1 h-6 w-6 flex-shrink-0 text-blue-600 dark:text-blue-400"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
                    />
                  </svg>
                  <div>
                    <p className="font-bold text-gray-900 dark:text-white">
                      <AutoT i18nKey="serviceDetail.quality.updates.title" />
                    </p>
                    <p className="text-sm text-gray-600 dark:text-gray-400">
                      <AutoT i18nKey="serviceDetail.quality.updates.desc" />
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <svg
                    className="mt-1 h-6 w-6 flex-shrink-0 text-blue-600 dark:text-blue-400"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
                    />
                  </svg>
                  <div>
                    <p className="font-bold text-gray-900 dark:text-white">
                      <AutoT i18nKey="serviceDetail.quality.photos.title" />
                    </p>
                    <p className="text-sm text-gray-600 dark:text-gray-400">
                      <AutoT i18nKey="serviceDetail.quality.photos.desc" />
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Right Column - Pricing & Booking */}
          <div className="order-first lg:order-last lg:col-span-1">
            <div className="rounded-2xl border-2 border-gray-200 bg-white p-4 shadow-xl sm:p-8 lg:sticky lg:top-8 dark:border-gray-700 dark:bg-gray-800">
              <h2 className="mb-4 text-xl font-black text-gray-900 sm:mb-6 sm:text-2xl dark:text-white">
                <AutoT i18nKey="serviceDetail.pricing.title" />
              </h2>

              {/* Pricing Display */}
              <div className="mb-6">
                <div>
                  <p className="mb-2 text-sm text-gray-600 dark:text-gray-400">
                    <AutoT i18nKey="serviceDetail.pricing.finalLabel" />
                  </p>
                  <p className="mb-3 text-2xl font-black text-blue-600 sm:text-3xl dark:text-blue-400">
                    <AutoT i18nKey="serviceDetail.pricing.confirmed" />
                  </p>
                  <p className="text-sm text-gray-600 dark:text-gray-400">
                    <AutoT i18nKey="serviceDetail.pricing.body" as="span" />
                  </p>
                  {estimatedPriceRange && (
                    <div className="mt-4 rounded-xl border border-blue-100 bg-blue-50/70 p-3 dark:border-blue-900/50 dark:bg-blue-900/20">
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-xs font-semibold uppercase tracking-wide text-blue-700 dark:text-blue-300">
                          <AutoT i18nKey="serviceDetail.pricing.typicalRange" />
                        </span>
                        <span
                          className="text-sm font-bold text-blue-900 dark:text-blue-100"
                          data-no-translate
                        >
                          {estimatedPriceRange}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-blue-700/80 dark:text-blue-200/80">
                        <AutoT i18nKey="serviceDetail.pricing.rangeHint" as="span" />
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* Features */}
              <div className="mb-6 space-y-3">
                {[
                  'serviceDetail.pricing.feature1',
                  'serviceDetail.pricing.featureProvider',
                  'serviceDetail.pricing.feature2',
                  'serviceDetail.pricing.featurePickup',
                  'serviceDetail.pricing.featureUpdates',
                ].map(featureKey => (
                  <div key={featureKey} className="flex items-center gap-2">
                    <svg
                      className="h-5 w-5 text-emerald-500"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M5 13l4 4L19 7"
                      />
                    </svg>
                    <span className="text-sm text-gray-700 dark:text-gray-300">
                      <AutoT i18nKey={featureKey} />
                    </span>
                  </div>
                ))}
              </div>

              {/* Action Buttons */}
              <div className="space-y-3">
                <button
                  onClick={handleBookNow}
                  className="min-h-[48px] w-full touch-manipulation rounded-xl bg-gradient-to-r from-blue-600 to-purple-600 px-6 py-4 text-base font-bold text-white shadow-lg transition-all hover:-translate-y-0.5 hover:shadow-xl active:scale-95 sm:text-lg"
                >
                  <AutoT i18nKey="serviceDetail.bookNow" />
                </button>
                <button
                  onClick={handleAddToCart}
                  className="min-h-[48px] w-full touch-manipulation rounded-xl border-2 border-blue-600 px-6 py-4 text-base font-bold text-blue-600 transition-colors hover:bg-blue-50 active:scale-95 sm:text-lg dark:text-blue-400 dark:hover:bg-blue-900/20"
                >
                  <AutoT i18nKey="serviceDetail.addToCart" />
                </button>
                {supportTel ? (
                  <a
                    href={supportTel}
                    className="block min-h-[48px] w-full touch-manipulation rounded-xl border-2 border-gray-300 px-6 py-4 text-center text-base font-semibold text-gray-700 transition-colors hover:bg-gray-50 active:scale-95 sm:text-lg dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-700"
                  >
                    <AutoT i18nKey="serviceDetail.callForQuote" />
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() => onNavigate?.(ViewEnum.SUPPORT)}
                    className="block min-h-[48px] w-full touch-manipulation rounded-xl border-2 border-gray-300 px-6 py-4 text-center text-base font-semibold text-gray-700 transition-colors hover:bg-gray-50 active:scale-95 sm:text-lg dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-700"
                  >
                    <AutoT i18nKey="serviceDetail.contactSupport" />
                  </button>
                )}
              </div>

              {/* Trust Badges */}
              <div className="mt-6 border-t border-gray-200 pt-6 dark:border-gray-700">
                <div className="flex items-center justify-center gap-4 text-xs text-gray-500 dark:text-gray-400">
                  <div className="flex items-center gap-1">
                    <svg className="h-4 w-4" fill="currentColor" viewBox="0 0 20 20">
                      <path
                        fillRule="evenodd"
                        d="M2.166 4.999A11.954 11.954 0 0010 1.944 11.954 11.954 0 0017.834 5c.11.65.166 1.32.166 2.001 0 5.225-3.34 9.67-8 11.317C5.34 16.67 2 12.225 2 7c0-.682.057-1.35.166-2.001zm11.541 3.708a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z"
                        clipRule="evenodd"
                      />
                    </svg>
                    <span>
                      <AutoT i18nKey="serviceDetail.secure" />
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    <svg className="h-4 w-4" fill="currentColor" viewBox="0 0 20 20">
                      <path
                        fillRule="evenodd"
                        d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z"
                        clipRule="evenodd"
                      />
                    </svg>
                    <span>
                      <AutoT i18nKey="serviceDetail.verified" />
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ServiceDetail;
