import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { Vehicle, BoostPackage } from '../types';
import { useFocusTrap } from '../utils/focusTrap';
import { Z_INDEX } from '../utils/zIndex';
import { CREDIT_FEATURED_PACKAGE_ID } from '../constants/boost';

interface BoostListingModalProps {
  vehicle: Vehicle | null;
  featuredCredits?: number;
  onClose: () => void;
  onBoost: (vehicleId: number, packageId: string) => Promise<void>;
}

// ---------- Premium inline SVG icon set (kept local to avoid new deps) ----------
type IconProps = { className?: string; size?: number; stroke?: number };
const Icon = ({
  size = 20,
  stroke = 1.75,
  className,
  children,
}: IconProps & { children: React.ReactNode }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 24 24"
    width={size}
    height={size}
    fill="none"
    stroke="currentColor"
    strokeWidth={stroke}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    {children}
  </svg>
);
const IconCheck = (p: IconProps) => (
  <Icon {...p}>
    <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
    <path d="M22 4L12 14.01l-3-3" />
  </Icon>
);
const IconRocket = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z" />
    <path d="M12 15l-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z" />
    <path d="M9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0" />
    <path d="M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5" />
  </Icon>
);
const IconEye = (p: IconProps) => (
  <Icon {...p}>
    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z" />
    <circle cx="12" cy="12" r="3" />
  </Icon>
);
const IconBolt = (p: IconProps) => (
  <Icon {...p}>
    <path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" />
  </Icon>
);
const IconCoin = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v10M9 9h4.5a1.5 1.5 0 0 1 0 3H10a1.5 1.5 0 0 0 0 3h5" />
  </Icon>
);
const IconShield = (p: IconProps) => (
  <Icon {...p}>
    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
  </Icon>
);
const IconStar = (p: IconProps) => (
  <Icon {...p}>
    <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
  </Icon>
);
const IconGlobe = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="12" cy="12" r="10" />
    <path d="M2 12h20M12 2a15.3 15.3 0 0 1 0 20M12 2a15.3 15.3 0 0 0 0 20" />
  </Icon>
);
const IconTrophy = (p: IconProps) => (
  <Icon {...p}>
    <path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4z" />
    <path d="M17 4h3v3a3 3 0 0 1-3 3M7 4H4v3a3 3 0 0 0 3 3" />
  </Icon>
);
const IconArrowUp = (p: IconProps) => (
  <Icon {...p}>
    <path d="M12 19V5M5 12l7-7 7 7" />
  </Icon>
);

const isCreditPackage = (pkg: BoostPackage) =>
  pkg.paymentMethod === 'credit' || pkg.id === CREDIT_FEATURED_PACKAGE_ID || pkg.price === 0;

const BoostListingModal: React.FC<BoostListingModalProps> = ({
  vehicle,
  featuredCredits = 0,
  onClose,
  onBoost,
}) => {
  const [selectedPackage, setSelectedPackage] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [boostPackages, setBoostPackages] = useState<BoostPackage[]>([]);
  const panelRef = useRef<HTMLDivElement>(null);
  const isOpen = Boolean(vehicle);
  useFocusTrap(panelRef, isOpen);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    const loadBoostPackages = async () => {
      try {
        const { BOOST_PACKAGES } = await import('../constants/boost');
        setBoostPackages(BOOST_PACKAGES);
      } catch (error) {
        console.error('Failed to load boost packages:', error);
      }
    };
    loadBoostPackages();
  }, []);

  const creditsAvailable = Math.max(0, Number(featuredCredits) || 0);

  const visiblePackages = useMemo(() => {
    return boostPackages.filter(pkg => {
      if (!isCreditPackage(pkg)) return true;
      // Always show the credit pack so sellers know the plan benefit exists.
      return true;
    });
  }, [boostPackages]);

  const selectedPkg = visiblePackages.find(p => p.id === selectedPackage) || null;
  const selectedIsCredit = selectedPkg ? isCreditPackage(selectedPkg) : false;
  const creditPackDisabled = creditsAvailable <= 0;

  if (!vehicle) return null;

  const handleBoost = async () => {
    if (!selectedPackage || !selectedPkg) return;
    if (isCreditPackage(selectedPkg) && creditPackDisabled) return;
    setIsProcessing(true);
    try {
      await onBoost(vehicle.id, selectedPackage);
    } catch (error) {
      console.error('Boost error:', error);
      // Parent handlers toast errors; keep modal open for retry.
    } finally {
      setIsProcessing(false);
    }
  };

  const getPackageMeta = (
    type: string,
    credit?: boolean
  ): { icon: React.ReactNode; tint: string; color: string } => {
    if (credit) {
      return {
        icon: <IconStar size={18} stroke={2} />,
        tint: 'rgba(255,107,53,0.12)',
        color: '#EA580C',
      };
    }
    switch (type) {
      case 'top_search':
        return {
          icon: <IconArrowUp size={18} stroke={2} />,
          tint: 'rgba(37,99,235,0.10)',
          color: '#1D4ED8',
        };
      case 'homepage_spotlight':
        return {
          icon: <IconStar size={18} stroke={2} />,
          tint: 'rgba(245,158,11,0.10)',
          color: '#B45309',
        };
      case 'featured_badge':
        return {
          icon: <IconTrophy size={18} stroke={2} />,
          tint: 'rgba(139,92,246,0.10)',
          color: '#6D28D9',
        };
      case 'multi_city':
        return {
          icon: <IconGlobe size={18} stroke={2} />,
          tint: 'rgba(16,185,129,0.10)',
          color: '#047857',
        };
      default:
        return {
          icon: <IconRocket size={18} stroke={2} />,
          tint: 'rgba(255,107,53,0.10)',
          color: '#EA580C',
        };
    }
  };

  const formatPrice = (n: number) =>
    n >= 10000000
      ? `${(n / 10000000).toFixed(2)} Cr`
      : n >= 100000
        ? `${(n / 100000).toFixed(2)} L`
        : n.toLocaleString('en-IN');

  const ctaLabel = selectedIsCredit ? 'Boost with credit' : 'Pay & Boost';

  const modalContent = (
    <div
      className="animate-fade-in fixed inset-0 flex items-end justify-center p-0 sm:items-center sm:p-4"
      style={{
        zIndex: Z_INDEX.modal,
        background: 'rgba(8,8,12,0.55)',
        backdropFilter: 'blur(8px)',
        WebkitBackdropFilter: 'blur(8px)',
      }}
      role="presentation"
    >
      <button
        type="button"
        className="absolute inset-0 cursor-default"
        aria-label="Close boost listing dialog"
        onClick={onClose}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="boost-listing-title"
        tabIndex={-1}
        className="animate-slide-in-up relative flex max-h-[92vh] min-h-0 w-full flex-col overflow-hidden rounded-t-3xl outline-none sm:max-h-[min(92vh,100dvh)] sm:max-w-3xl sm:rounded-3xl"
        style={{
          background: '#FFFFFF',
          border: '1px solid rgba(15,23,42,0.06)',
          boxShadow: '0 30px 60px -20px rgba(0,0,0,0.40)',
        }}
      >
        <div
          className="relative shrink-0 overflow-hidden px-5 pb-5 pt-5 text-white sm:px-6 sm:pt-6"
          style={{ background: 'linear-gradient(180deg, #0B0B0F 0%, #16161D 70%, #1C1C24 100%)' }}
        >
          <div aria-hidden className="pointer-events-none absolute inset-0">
            <div
              className="absolute -left-16 -top-20 h-64 w-64 rounded-full"
              style={{
                background: 'radial-gradient(closest-side, rgba(255,107,53,0.22), transparent 70%)',
              }}
            />
            <div
              className="absolute -bottom-24 -right-20 h-72 w-72 rounded-full"
              style={{
                background:
                  'radial-gradient(closest-side, rgba(168,135,255,0.12), transparent 70%)',
              }}
            />
            <div
              className="absolute inset-x-0 bottom-0 h-px"
              style={{
                background:
                  'linear-gradient(90deg, transparent, rgba(255,255,255,0.10), transparent)',
              }}
            />
          </div>

          <div className="relative mb-3 flex justify-center sm:hidden">
            <span
              className="h-1 w-10 rounded-full"
              style={{ background: 'rgba(255,255,255,0.18)' }}
            />
          </div>

          <div className="relative flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              <span
                className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl text-white"
                style={{
                  background: 'linear-gradient(135deg, #FF8456 0%, #FF6B35 100%)',
                  boxShadow:
                    '0 10px 22px -10px rgba(255,107,53,0.55), inset 0 1px 0 rgba(255,255,255,0.20)',
                }}
              >
                <IconRocket size={20} stroke={1.9} />
              </span>
              <div className="min-w-0">
                <p className="text-[10.5px] font-semibold uppercase tracking-[0.22em] text-white/45">
                  Boost
                </p>
                <h2
                  id="boost-listing-title"
                  className="font-semibold tracking-tight text-white"
                  style={{ fontSize: 22, lineHeight: 1.15, letterSpacing: '-0.02em' }}
                >
                  Promote your listing
                </h2>
                <p className="mt-1.5 truncate text-[12px] font-medium text-white/55">
                  {vehicle.year} {vehicle.make} {vehicle.model} · ₹{formatPrice(vehicle.price)}
                </p>
                <p className="mt-1 text-[11px] font-medium text-white/50">
                  Boost credits available: {creditsAvailable}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-white/85 transition-transform active:scale-95"
              style={{
                background: 'rgba(255,255,255,0.06)',
                border: '1px solid rgba(255,255,255,0.10)',
                backdropFilter: 'blur(10px)',
                WebkitBackdropFilter: 'blur(10px)',
              }}
            >
              ✕
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 pb-4 pt-5 sm:px-6 sm:pt-6">
          <div className="grid grid-cols-3 gap-2.5">
            {[
              {
                icon: <IconEye size={15} stroke={2} />,
                label: '3× more views',
                sub: 'Get noticed faster',
                tint: 'rgba(37,99,235,0.10)',
                color: '#1D4ED8',
              },
              {
                icon: <IconBolt size={15} stroke={2} />,
                label: 'Sell faster',
                sub: 'Lower listing time',
                tint: 'rgba(245,158,11,0.10)',
                color: '#B45309',
              },
              {
                icon: <IconCoin size={15} stroke={2} />,
                label: 'Better price',
                sub: 'Premium visibility',
                tint: 'rgba(16,185,129,0.10)',
                color: '#047857',
              },
            ].map((b, i) => (
              <div
                key={i}
                className="rounded-2xl p-3"
                style={{ background: '#FFFFFF', border: '1px solid rgba(15,23,42,0.06)' }}
              >
                <span
                  className="mb-2 grid h-8 w-8 place-items-center rounded-xl"
                  style={{ background: b.tint, color: b.color }}
                >
                  {b.icon}
                </span>
                <p
                  className="text-[11.5px] font-bold tracking-tight text-slate-900"
                  style={{ letterSpacing: '-0.01em' }}
                >
                  {b.label}
                </p>
                <p className="mt-0.5 text-[10.5px] font-medium leading-snug text-slate-500">
                  {b.sub}
                </p>
              </div>
            ))}
          </div>

          <div>
            <div className="mb-3 flex items-end justify-between">
              <div>
                <p className="text-[10.5px] font-semibold uppercase tracking-[0.18em] text-slate-400">
                  Packages
                </p>
                <h3
                  className="text-[15.5px] font-semibold tracking-tight text-slate-900"
                  style={{ letterSpacing: '-0.01em' }}
                >
                  Choose your boost
                </h3>
              </div>
              <span
                className="rounded-full px-2 py-1 text-[10px] font-bold uppercase tracking-[0.16em]"
                style={{ background: 'rgba(16,185,129,0.10)', color: '#047857' }}
              >
                Instant
              </span>
            </div>

            <div className="space-y-2.5">
              {visiblePackages.length === 0 ? (
                <div
                  className="rounded-2xl py-8 text-center"
                  style={{
                    background: 'rgba(15,23,42,0.025)',
                    border: '1px solid rgba(15,23,42,0.06)',
                  }}
                >
                  <p className="text-[12.5px] font-medium text-slate-500">Loading packages…</p>
                </div>
              ) : (
                visiblePackages.map(pkg => {
                  const credit = isCreditPackage(pkg);
                  const disabled = credit && creditPackDisabled;
                  const m = getPackageMeta(pkg.type, credit);
                  const isSelected = selectedPackage === pkg.id;
                  const isBest = !credit && pkg.id.includes('_7');
                  return (
                    <div
                      key={pkg.id}
                      role="button"
                      tabIndex={disabled ? -1 : 0}
                      aria-disabled={disabled}
                      onClick={() => {
                        if (disabled) return;
                        setSelectedPackage(pkg.id);
                      }}
                      onKeyDown={e => {
                        if (disabled) return;
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedPackage(pkg.id);
                        }
                      }}
                      className={`relative rounded-2xl p-4 transition-all ${disabled ? 'cursor-not-allowed opacity-55' : 'cursor-pointer active:scale-[0.99]'}`}
                      style={{
                        background: isSelected
                          ? 'linear-gradient(180deg, #FFF7F2, #FFFFFF)'
                          : '#FFFFFF',
                        border: `1.5px solid ${isSelected ? '#FF6B35' : 'rgba(15,23,42,0.08)'}`,
                        boxShadow: isSelected
                          ? '0 12px 28px -12px rgba(255,107,53,0.30), 0 1px 2px rgba(255,107,53,0.10)'
                          : '0 1px 2px rgba(15,23,42,0.04)',
                      }}
                    >
                      <div className="flex items-start gap-3">
                        <span
                          className="grid h-10 w-10 shrink-0 place-items-center rounded-xl"
                          style={{ background: m.tint, color: m.color }}
                        >
                          {m.icon}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h4
                              className="text-[14.5px] font-semibold tracking-tight text-slate-900"
                              style={{ letterSpacing: '-0.01em' }}
                            >
                              {pkg.name}
                            </h4>
                            {credit && (
                              <span
                                className="inline-flex items-center gap-1 rounded-full px-2 py-[3px] text-[9.5px] font-bold uppercase tracking-wider"
                                style={{ background: 'rgba(255,107,53,0.12)', color: '#C2410C' }}
                              >
                                Plan credit
                              </span>
                            )}
                            {isBest && (
                              <span
                                className="inline-flex items-center gap-1 rounded-full px-2 py-[3px] text-[9.5px] font-bold uppercase tracking-wider"
                                style={{
                                  background: 'linear-gradient(135deg, #34D399, #10B981)',
                                  color: '#FFFFFF',
                                }}
                              >
                                Best value
                              </span>
                            )}
                          </div>
                          <ul className="mt-2 space-y-1.5">
                            {pkg.features.map((feature, idx) => (
                              <li
                                key={idx}
                                className="flex items-start gap-2 text-[12px] font-medium leading-snug text-slate-600"
                              >
                                <span className="mt-0.5 shrink-0 text-emerald-600">
                                  <IconCheck size={11} stroke={2.4} />
                                </span>
                                {feature}
                              </li>
                            ))}
                          </ul>
                          <p className="mt-2 text-[10.5px] font-medium uppercase tracking-[0.14em] text-slate-400">
                            Duration · {pkg.durationDays} days
                          </p>
                          {credit && disabled && (
                            <p className="mt-1.5 text-[11px] font-medium text-amber-700">
                              No boost credits left. Upgrade your plan or pick a paid pack.
                            </p>
                          )}
                        </div>
                        <div className="shrink-0 text-right">
                          {credit ? (
                            <>
                              <div
                                className="text-[18px] font-bold tracking-tight"
                                style={{ color: '#FF6B35', letterSpacing: '-0.02em' }}
                              >
                                1 credit
                              </div>
                              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                                {creditsAvailable} left
                              </p>
                            </>
                          ) : (
                            <>
                              <div
                                className="text-[22px] font-bold tracking-tight"
                                style={{ color: '#FF6B35', letterSpacing: '-0.02em' }}
                              >
                                ₹{pkg.price}
                              </div>
                              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                                One-time
                              </p>
                            </>
                          )}
                        </div>
                      </div>

                      {isSelected && !disabled && (
                        <div
                          className="absolute -right-2 -top-2 grid h-7 w-7 place-items-center rounded-full text-white"
                          style={{
                            background: 'linear-gradient(135deg, #FF8456, #FF6B35)',
                            boxShadow: '0 6px 14px -6px rgba(255,107,53,0.55)',
                          }}
                        >
                          <IconCheck size={14} stroke={2.6} />
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>

          <div className="flex flex-wrap gap-2 pt-1">
            {[
              {
                icon: <IconShield size={12} stroke={2.2} />,
                label: selectedIsCredit ? 'Uses plan credit' : 'Secure payment',
              },
              { icon: <IconBolt size={12} stroke={2.2} />, label: 'Instant activation' },
            ].map((b, i) => (
              <span
                key={i}
                className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold"
                style={{
                  background: 'rgba(15,23,42,0.04)',
                  color: '#475569',
                  border: '1px solid rgba(15,23,42,0.06)',
                }}
              >
                {b.icon}
                {b.label}
              </span>
            ))}
          </div>
        </div>

        <div
          className="flex shrink-0 gap-2.5 px-5 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:px-6"
          style={{
            background: 'rgba(248,250,252,0.85)',
            borderTop: '1px solid rgba(15,23,42,0.06)',
            backdropFilter: 'blur(10px)',
            WebkitBackdropFilter: 'blur(10px)',
          }}
        >
          <button
            type="button"
            onClick={onClose}
            disabled={isProcessing}
            className="inline-flex flex-1 items-center justify-center rounded-2xl py-3 text-[13px] font-semibold text-slate-700 transition-transform active:scale-[0.98] disabled:opacity-50"
            style={{ background: 'rgba(15,23,42,0.04)', border: '1px solid rgba(15,23,42,0.06)' }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleBoost}
            disabled={!selectedPackage || isProcessing || (selectedIsCredit && creditPackDisabled)}
            className="inline-flex flex-[1.4] items-center justify-center gap-2 rounded-2xl py-3 text-[13px] font-semibold text-white transition-transform active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
            style={{
              background: selectedPackage
                ? 'linear-gradient(135deg, #FF8456 0%, #FF6B35 100%)'
                : 'linear-gradient(135deg, #14141C 0%, #0B0B11 100%)',
              border: '1px solid rgba(255,255,255,0.06)',
              boxShadow: selectedPackage
                ? '0 14px 30px -12px rgba(255,107,53,0.45)'
                : '0 14px 30px -14px rgba(11,11,15,0.55)',
            }}
          >
            {isProcessing ? (
              <>
                <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24">
                  <circle
                    className="opacity-25"
                    cx="12"
                    cy="12"
                    r="10"
                    stroke="currentColor"
                    strokeWidth="4"
                    fill="none"
                  />
                  <path
                    className="opacity-75"
                    fill="currentColor"
                    d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                  />
                </svg>
                Processing…
              </>
            ) : (
              <>
                <IconRocket size={15} stroke={2} />
                {selectedPackage ? ctaLabel : 'Boost now'}
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );

  if (typeof document === 'undefined') {
    return modalContent;
  }

  return createPortal(modalContent, document.body);
};

export default BoostListingModal;
