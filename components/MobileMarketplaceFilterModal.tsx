import React, { useEffect, useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { TFunction } from 'i18next';
import type { MobileFilterCategoryId } from './mobileFilterTypes.js';
import { useFocusTrap } from '../utils/focusTrap';
import { Z_INDEX } from '../utils/zIndex';
import { pushHardwareBackHandler } from '../utils/hardwareBackRegistry';

const SIDEBAR_ITEMS: { id: MobileFilterCategoryId; labelKey: string }[] = [
  { id: 'price', labelKey: 'listings.mobileFilter.catPrice' },
  { id: 'brand', labelKey: 'listings.mobileFilter.catBrandModel' },
  { id: 'body', labelKey: 'listings.mobileFilter.catBody' },
  { id: 'year', labelKey: 'listings.mobileFilter.catYear' },
  { id: 'kms', labelKey: 'listings.mobileFilter.catKms' },
  { id: 'fuel', labelKey: 'listings.mobileFilter.catFuel' },
  { id: 'transmission', labelKey: 'listings.mobileFilter.catTransmission' },
  { id: 'ownership', labelKey: 'listings.mobileFilter.catOwnership' },
  { id: 'state', labelKey: 'listings.mobileFilter.catState' },
];

export interface MobileMarketplaceFilterModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeCategory: MobileFilterCategoryId;
  onActiveCategoryChange: (id: MobileFilterCategoryId) => void;
  /** Categories with a non-default filter selection (shows dot on sidebar). */
  categoryActiveMap?: Partial<Record<MobileFilterCategoryId, boolean>>;
  children: React.ReactNode;
  footer: React.ReactNode;
  t: TFunction;
}

/**
 * Full-screen filter layout: left category rail, right options, sticky footer (CLEAR ALL + primary CTA).
 */
export const MobileMarketplaceFilterModal: React.FC<MobileMarketplaceFilterModalProps> = ({
  isOpen,
  onClose,
  activeCategory,
  onActiveCategoryChange,
  categoryActiveMap = {},
  children,
  footer,
  t,
}) => {
  const panelRef = useRef<HTMLDivElement>(null);
  useFocusTrap(panelRef, isOpen);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    const unregisterBack = pushHardwareBackHandler(() => {
      onClose();
      return true;
    });
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      unregisterBack();
    };
  }, [isOpen, onClose]);

  // Ensure the portal target exists (only on the client).
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (typeof document === 'undefined') return;
    setPortalTarget(document.body);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const body = document.body;
    if (!body) return;
    const prevOverflow = body.style.overflow;
    body.style.overflow = 'hidden';
    return () => {
      body.style.overflow = prevOverflow;
    };
  }, [isOpen]);

  if (!isOpen || !portalTarget) return null;

  // Rendered through a portal to document.body so the modal escapes the
  // `.native-app` / `.native-scroll` transform trap (transform creates a new
  // containing block for fixed-position descendants AND a stacking context,
  // which was clipping the modal to the scrollable <main> region and letting
  // the bottom nav paint on top of it).
  const modal = (
    <div
      className="mobile-marketplace-filter-modal-root"
      style={{ position: 'fixed', inset: 0, zIndex: Z_INDEX.modal }}
    >
      <div
        className="fixed inset-0 bg-black/45"
        aria-hidden="true"
        onClick={onClose}
        role="presentation"
      />
      <div
        ref={panelRef}
        className="fixed inset-0 flex flex-col bg-white outline-none"
        style={{
          zIndex: Z_INDEX.modal + 1,
          paddingBottom: 'env(safe-area-inset-bottom, 0)',
          paddingTop: 'env(safe-area-inset-top, 0)',
        }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="mobile-filter-dialog-title"
        tabIndex={-1}
      >
        <div className="flex min-h-0 flex-1">
          <nav
            className="native-scroll w-[38%] max-w-[148px] shrink-0 overflow-y-auto border-r border-gray-200/80 bg-[#F5F5F5] shadow-[4px_0_12px_-8px_rgba(0,0,0,0.15)]"
            aria-label={t('listings.mobileFilter.categoriesAria')}
          >
            {SIDEBAR_ITEMS.map(item => {
              const active = activeCategory === item.id;
              const hasSelection = Boolean(categoryActiveMap[item.id]);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onActiveCategoryChange(item.id)}
                  aria-current={active ? 'true' : undefined}
                  className={`flex w-full items-center justify-between gap-2 border-b border-gray-200/60 px-3 py-3.5 text-left text-sm font-semibold leading-tight transition-colors ${
                    active
                      ? 'border-l-4 border-orange-500 bg-[#222222] text-white'
                      : hasSelection
                        ? 'border-l-4 border-orange-500 bg-orange-50 text-gray-900'
                        : 'border-l-4 border-transparent text-gray-800 active:bg-gray-200/80'
                  }`}
                >
                  <span>{t(item.labelKey)}</span>
                  {hasSelection && (
                    <span
                      className={`h-2 w-2 shrink-0 rounded-full ${
                        active ? 'bg-orange-400 ring-2 ring-white/80' : 'bg-orange-500'
                      }`}
                      aria-hidden
                    />
                  )}
                </button>
              );
            })}
          </nav>
          <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-white">
            <div className="flex shrink-0 items-center justify-end border-b border-gray-100 px-3 py-2">
              <span id="mobile-filter-dialog-title" className="sr-only">
                {t('listings.filtersTitle')}
              </span>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg p-2.5 text-gray-600 active:bg-gray-100"
                aria-label={t('listings.mobileFilter.closeAria')}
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
            <div className="native-scroll flex-1 overflow-y-auto px-4 py-3">{children}</div>
          </div>
        </div>
        <div className="safe-bottom shrink-0 border-t border-black/20 bg-[#222222]">{footer}</div>
      </div>
    </div>
  );

  return createPortal(modal, portalTarget);
};

export default MobileMarketplaceFilterModal;
