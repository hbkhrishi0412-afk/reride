import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { TFunction } from 'i18next';
import { pushHardwareBackHandler } from '../utils/hardwareBackRegistry';

export interface MobileSortSheetProps {
  isOpen: boolean;
  onClose: () => void;
  sortOrder: string;
  onSortChange: (value: string) => void;
  options: Record<string, string>;
  t: TFunction;
}

export const MobileSortSheet: React.FC<MobileSortSheetProps> = ({
  isOpen,
  onClose,
  sortOrder,
  onSortChange,
  options,
  t,
}) => {
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (typeof document === 'undefined') return;
    setPortalTarget(document.body);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const body = document.body;
    if (!body) return;
    const prev = body.style.overflow;
    body.style.overflow = 'hidden';
    return () => {
      body.style.overflow = prev;
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    return pushHardwareBackHandler(() => {
      onClose();
      return true;
    });
  }, [isOpen, onClose]);

  if (!isOpen || !portalTarget) return null;

  // Portal to body so the sheet escapes the `.native-app` / `.native-scroll`
  // transform containing-block (same fix as MobileMarketplaceFilterModal).
  const sheet = (
    <div style={{ position: 'fixed', inset: 0, zIndex: 9997 }}>
      <div
        className="fixed inset-0 bg-black/50"
        style={{ zIndex: 9996 }}
        onClick={onClose}
        onKeyDown={e => e.key === 'Escape' && onClose()}
        role="presentation"
        aria-hidden="true"
      />
      <div
        className="safe-bottom fixed bottom-0 left-0 right-0 flex max-h-[70vh] flex-col rounded-t-2xl bg-white shadow-2xl"
        style={{ zIndex: 9997 }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="mobile-sort-title"
      >
        <div className="flex justify-center pb-1 pt-3">
          <div className="h-1 w-10 rounded-full bg-gray-300" />
        </div>
        <div className="flex items-center justify-between border-b border-gray-100 px-4 pb-2">
          <h2 id="mobile-sort-title" className="text-lg font-bold text-gray-900">
            {t('listings.mobileFilter.sortTitle')}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="-mr-2 p-2 text-gray-500"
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
        <ul className="native-scroll overflow-y-auto px-2 py-2">
          {Object.entries(options).map(([key, label]) => {
            const selected = sortOrder === key;
            return (
              <li key={key}>
                <button
                  type="button"
                  onClick={() => {
                    onSortChange(key);
                    onClose();
                  }}
                  className={`w-full rounded-xl px-4 py-3.5 text-left text-base font-medium transition-colors ${
                    selected
                      ? 'bg-slate-100 text-slate-900 ring-1 ring-slate-200'
                      : 'text-gray-900 active:bg-gray-50'
                  }`}
                >
                  {label}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );

  return createPortal(sheet, portalTarget);
};

export default MobileSortSheet;
