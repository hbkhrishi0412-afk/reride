import React, { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from '../types.js';
import { registeredAddressIndia } from '../constants/legalContact.js';
import { FOOTER_HELP_AND_LEGAL_ITEMS } from '../constants/helpLegalNav.js';
import { WEBSITE_PAGE_GUTTERS } from './WebsitePageShell';

interface FooterProps {
  onNavigate: (view: View) => void;
}

const Footer: React.FC<FooterProps> = ({ onNavigate }) => {
  const { t } = useTranslation();

  const linkClass =
    'block text-gray-300 hover:text-white transition-colors duration-300 hover:translate-x-1 transform text-left';

  const NavButton: React.FC<{ view: View; children: React.ReactNode }> = ({ view, children }) => (
    <button type="button" onClick={() => onNavigate(view)} className={linkClass}>
      {children}
    </button>
  );

  return (
    <footer className="relative overflow-hidden bg-gradient-to-br from-slate-900 via-gray-900 to-black">
      <div className="absolute inset-0 overflow-hidden">
        <div className="absolute right-10 top-10 h-64 w-64 rounded-full bg-gradient-to-br from-blue-500/10 to-purple-500/10 blur-3xl" />
        <div className="absolute bottom-10 left-10 h-80 w-80 rounded-full bg-gradient-to-tr from-orange-500/5 to-pink-500/5 blur-3xl" />
      </div>

      <div className={`relative z-10 ${WEBSITE_PAGE_GUTTERS} mt-4 py-4 sm:mt-5 sm:py-5`}>
        <div className="mb-3 grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-4">
          <div className="lg:col-span-1">
            <div className="mb-3 flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-reride-orange to-orange-400 shadow-orange">
                <svg
                  className="h-4 w-4 text-white"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2.2}
                    d="M3 13l1.5-4.5A2 2 0 016.4 7h11.2a2 2 0 011.9 1.5L21 13m-18 0h18m-18 0v4a1 1 0 001 1h1a1 1 0 001-1v-1h10v1a1 1 0 001 1h1a1 1 0 001-1v-4M6.5 16h.01M17.5 16h.01"
                  />
                </svg>
              </span>
              <span className="text-xl font-extrabold tracking-tight text-white">ReRide</span>
            </div>
            <p className="mb-3 max-w-md text-sm leading-normal text-gray-300/90">
              {t('footer.tagline')}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.07] px-3 py-1.5">
                <span className="text-xs font-semibold text-white">
                  {t('footer.verifiedPlatform')}
                </span>
              </div>
              <div className="flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.07] px-3 py-1.5">
                <span className="text-xs font-semibold text-white">{t('footer.dealTracking')}</span>
              </div>
              <div className="flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.07] px-3 py-1.5">
                <span className="text-sm leading-none" aria-hidden="true">
                  🇮🇳
                </span>
                <span className="text-xs font-semibold text-white">
                  {t('footer.madeInIndiaBadge', { defaultValue: 'Made in India' })}
                </span>
              </div>
            </div>
          </div>

          <div>
            <h3 className="mb-2 text-base font-bold text-white">
              {t('footer.platform', { defaultValue: 'Platform' })}
            </h3>
            <div className="space-y-1.5">
              <NavButton view={View.USED_CARS}>{t('footer.buyUsedCars')}</NavButton>
              <NavButton view={View.SELL_CAR}>{t('footer.sellYourCar')}</NavButton>
              <NavButton view={View.SAFETY_CENTER}>
                {t('footer.howDealsWork', { defaultValue: 'How deals work' })}
              </NavButton>
              <NavButton view={View.DEALER_PROFILES}>{t('footer.dealerNetwork')}</NavButton>
              <NavButton view={View.CAR_SERVICES}>{t('nav.carServices')}</NavButton>
              <NavButton view={View.PARKING}>
                {t('nav.parking', { defaultValue: 'Parking' })}
              </NavButton>
            </div>
          </div>

          <div>
            <h3 className="mb-2 text-base font-bold text-white">
              {t('footer.helpAndLegal', { defaultValue: 'Help & legal' })}
            </h3>
            <div className="space-y-1.5">
              {FOOTER_HELP_AND_LEGAL_ITEMS.map(item => (
                <NavButton key={item.view} view={item.view}>
                  {t(item.labelKey, { defaultValue: item.defaultLabel })}
                </NavButton>
              ))}
            </div>
          </div>
        </div>

        <div className="border-t border-gray-700 pt-3">
          <div className="flex flex-col items-start justify-between gap-2 md:flex-row md:items-center">
            <div>
              <p className="text-gray-400">
                {t('footer.copyright', { year: new Date().getFullYear() })}
              </p>
              {registeredAddressIndia ? (
                <p className="mt-1 max-w-xl text-xs text-gray-500">{registeredAddressIndia}</p>
              ) : null}
            </div>
            <span className="text-sm text-gray-400">{t('footer.madeInIndia')}</span>
          </div>
        </div>
      </div>
    </footer>
  );
};

export default memo(Footer);
