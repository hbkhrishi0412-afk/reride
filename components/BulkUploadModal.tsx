import React, { useState, useCallback, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import type { Vehicle } from '../types';
import { VehicleCategory } from '../types';
import { useFocusTrap } from '../utils/focusTrap';
import { Z_INDEX } from '../utils/zIndex';

interface BulkUploadModalProps {
  onClose: () => void;
  onAddMultipleVehicles: (
    vehicles: Omit<Vehicle, 'id' | 'averageRating' | 'ratingCount'>[]
  ) => void;
  sellerEmail: string;
}

// RFC 4180-ish CSV parser: handles quoted fields, embedded commas, escaped quotes (""), CRLF.
const parseCSVLine = (line: string): string[] => {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      fields.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current);
  return fields.map(f => f.trim());
};

const parseCSV = (csvText: string): Record<string, string>[] => {
  // Strip BOM (Excel exports prepend \ufeff) and normalize CRLF → LF.
  const normalized = csvText.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
  const rawLines = normalized.split('\n').filter(line => line.trim().length > 0);
  if (rawLines.length < 2) return [];
  const headers = parseCSVLine(rawLines[0]);
  const rows: Record<string, string>[] = [];
  for (let i = 1; i < rawLines.length; i++) {
    const values = parseCSVLine(rawLines[i]);
    if (values.length !== headers.length) {
      // Skip malformed rows rather than silently misaligning columns.
      continue;
    }
    const row: Record<string, string> = {};
    headers.forEach((header, idx) => {
      row[header] = values[idx];
    });
    rows.push(row);
  }
  return rows;
};

const VALID_CATEGORIES = new Set<string>(Object.values(VehicleCategory));

/** Column order matches the New Vehicle listing form (Overview → Specs → Description). */
const CSV_TEMPLATE = `category,make,model,variant,year,registrationYear,price,mileage,noOfOwners,rto,state,city,insuranceType,insuranceValidity,transmission,fuelType,fuelEfficiency,color,features,description,imageUrls
four-wheeler,Tata,Nexon,XZ+,2022,2022,950000,22000,1,MH12,MH,Pune,Comprehensive,Aug 2026,Manual,Petrol,18 KMPL,Red,"Sunroof|Alloy Wheels|ABS","Excellent condition Nexon with low mileage.",
two-wheeler,Royal Enfield,Classic 350,Halcyon,2023,2023,210000,5000,1,RJ14,RJ,Jaipur,Comprehensive,Mar 2026,Manual,Petrol,35 KMPL,Black,ABS,"Almost new single-owner bike.",
`;

const REQUIRED_FIELDS = [
  'category',
  'make',
  'model',
  'year',
  'registrationYear',
  'price',
  'mileage',
  'state',
  'city',
] as const;

function parsePipeList(value?: string): string[] {
  if (!value?.trim()) return [];
  return value
    .split('|')
    .map(s => s.trim())
    .filter(Boolean);
}

function parseOptionalInt(value: string | undefined, fallback?: number): number {
  if (value == null || String(value).trim() === '') return fallback ?? NaN;
  const n = parseInt(String(value).replace(/[^\d]/g, ''), 10);
  return Number.isFinite(n) ? n : NaN;
}

const BulkUploadModal: React.FC<BulkUploadModalProps> = ({
  onClose,
  onAddMultipleVehicles,
  sellerEmail,
}) => {
  const { t } = useTranslation();
  const panelRef = useRef<HTMLDivElement>(null);
  useFocusTrap(panelRef, true);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const [step, setStep] = useState(1);
  const [file, setFile] = useState<File | null>(null);
  const [parsedData, setParsedData] = useState<
    Omit<Vehicle, 'id' | 'averageRating' | 'ratingCount'>[]
  >([]);
  const [errors, setErrors] = useState<string[]>([]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      setFile(e.target.files[0]);
    }
  };

  const handleParseAndValidate = useCallback(() => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = e => {
      const text = e.target?.result as string;
      const jsonData = parseCSV(text);
      const validationErrors: string[] = [];
      const validVehicles: Omit<Vehicle, 'id' | 'averageRating' | 'ratingCount'>[] = [];

      jsonData.forEach((row, index) => {
        let hasError = false;
        for (const field of REQUIRED_FIELDS) {
          if (!String(row[field] ?? '').trim()) {
            validationErrors.push(
              t('dashboard.bulkModal.error.missingField', { row: index + 2, field })
            );
            hasError = true;
          }
        }

        const category = String(row.category ?? '')
          .trim()
          .toLowerCase();
        if (category && !VALID_CATEGORIES.has(category)) {
          validationErrors.push(
            `Row ${index + 2}: invalid category "${row.category}". Use four-wheeler, two-wheeler, three-wheeler, commercial, farm, or construction.`
          );
          hasError = true;
        }

        if (hasError) return;

        const year = parseOptionalInt(row.year);
        const registrationYear = parseOptionalInt(row.registrationYear, year);
        const price = parseOptionalInt(row.price);
        const mileage = parseOptionalInt(row.mileage, 0);
        const noOfOwners = parseOptionalInt(row.noOfOwners, 1);
        const imageUrls = parsePipeList(row.imageUrls);

        const newVehicle: Omit<Vehicle, 'id' | 'averageRating' | 'ratingCount'> = {
          category: category as VehicleCategory,
          make: row.make.trim(),
          model: row.model.trim(),
          variant: row.variant?.trim() || undefined,
          year,
          registrationYear,
          price,
          mileage,
          fuelType: row.fuelType?.trim() || 'Petrol',
          transmission: row.transmission?.trim() || 'Automatic',
          color: row.color?.trim() || '',
          noOfOwners: Number.isFinite(noOfOwners) ? noOfOwners : 1,
          city: row.city.trim(),
          state: row.state.trim(),
          location: `${row.city.trim()}, ${row.state.trim()}`,
          rto: row.rto?.trim() || '',
          insuranceValidity: row.insuranceValidity?.trim() || '',
          insuranceType: row.insuranceType?.trim() || 'Comprehensive',
          fuelEfficiency: row.fuelEfficiency?.trim() || '',
          features: parsePipeList(row.features),
          description: row.description?.trim() || '',
          engine: '',
          displacement: row.displacement?.trim() || '',
          groundClearance: row.groundClearance?.trim() || '',
          bootSpace: row.bootSpace?.trim() || '',
          images: imageUrls,
          sellerEmail,
          status: 'published',
          isFeatured: false,
          views: 0,
          inquiriesCount: 0,
          certifiedInspection: null,
          documents: [],
          serviceRecords: [],
          accidentHistory: [],
        };

        if (
          !Number.isFinite(newVehicle.year) ||
          !Number.isFinite(newVehicle.registrationYear) ||
          !Number.isFinite(newVehicle.price) ||
          newVehicle.price <= 0 ||
          !Number.isFinite(newVehicle.mileage) ||
          newVehicle.mileage < 0
        ) {
          validationErrors.push(t('dashboard.bulkModal.error.numericFields', { row: index + 2 }));
          return;
        }
        validVehicles.push(newVehicle);
      });

      setErrors(validationErrors);
      setParsedData(validVehicles);
      setStep(2);
    };
    reader.readAsText(file);
  }, [file, sellerEmail, t]);

  const handleConfirm = () => {
    if (parsedData.length > 0) {
      onAddMultipleVehicles(parsedData);
    }
    onClose();
  };

  const downloadTemplate = () => {
    const blob = new Blob([CSV_TEMPLATE], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    link.setAttribute('download', 'vehicle_upload_template.csv');
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const cardStyle: React.CSSProperties = {
    background: '#FFFFFF',
    border: '1px solid rgba(15,23,42,0.06)',
    boxShadow: '0 1px 2px rgba(15,23,42,0.04), 0 8px 24px -16px rgba(15,23,42,0.20)',
  };

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const modalContent = (
    <div
      className="animate-fade-in fixed inset-0 flex items-center justify-center p-4"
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
        aria-label="Close bulk upload dialog"
        onClick={onClose}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="bulk-upload-title"
        tabIndex={-1}
        className="animate-slide-in-up relative flex max-h-[92vh] min-h-0 w-full -translate-y-24 flex-col overflow-hidden rounded-3xl outline-none sm:max-h-[min(92vh,100dvh)] sm:max-w-2xl"
        style={{
          background: '#FFFFFF',
          border: '1px solid rgba(15,23,42,0.06)',
          boxShadow: '0 30px 60px -20px rgba(0,0,0,0.40)',
        }}
      >
        {/* Premium obsidian header */}
        <div
          className="relative shrink-0 overflow-hidden px-5 pb-5 pt-5 text-white sm:px-6 sm:pt-6"
          style={{ background: 'linear-gradient(180deg, #0B0B0F 0%, #16161D 70%, #1C1C24 100%)' }}
        >
          <div aria-hidden className="pointer-events-none absolute inset-0">
            <div
              className="absolute -left-16 -top-20 h-64 w-64 rounded-full"
              style={{
                background: 'radial-gradient(closest-side, rgba(255,107,53,0.20), transparent 70%)',
              }}
            />
            <div
              className="absolute -bottom-24 -right-20 h-72 w-72 rounded-full"
              style={{
                background:
                  'radial-gradient(closest-side, rgba(168,135,255,0.10), transparent 70%)',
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

          {/* Drag handle (mobile) */}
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
                <svg
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden
                >
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12" />
                </svg>
              </span>
              <div className="min-w-0">
                <p className="text-[10.5px] font-semibold uppercase tracking-[0.22em] text-white/45">
                  Bulk upload
                </p>
                <h2
                  id="bulk-upload-title"
                  className="font-semibold tracking-tight text-white"
                  style={{ fontSize: 22, lineHeight: 1.15, letterSpacing: '-0.02em' }}
                >
                  {t('dashboard.bulkModal.title')}
                </h2>
                <p className="mt-1.5 text-[12px] font-medium text-white/55">
                  {t('dashboard.bulkModal.subtitle')}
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

          {/* Step indicator */}
          <div className="relative mt-5 flex items-center gap-2">
            {[1, 2].map(s => {
              const isActive = step === s;
              const isDone = step > s;
              return (
                <div key={s} className="flex flex-1 items-center gap-2">
                  <span
                    className="grid h-6 w-6 place-items-center rounded-full text-[11px] font-bold"
                    style={{
                      background:
                        isActive || isDone
                          ? 'linear-gradient(135deg, #FF8456, #FF6B35)'
                          : 'rgba(255,255,255,0.08)',
                      color: '#FFFFFF',
                      border: `1px solid ${isActive || isDone ? 'transparent' : 'rgba(255,255,255,0.14)'}`,
                    }}
                  >
                    {isDone ? '✓' : s}
                  </span>
                  <span className="text-[11px] font-semibold tracking-tight text-white/70">
                    {s === 1 ? 'Upload' : 'Review'}
                  </span>
                  {s === 1 && (
                    <span
                      aria-hidden
                      className="mx-1 h-px flex-1"
                      style={{
                        background:
                          'linear-gradient(90deg, rgba(255,255,255,0.22), rgba(255,255,255,0.06))',
                      }}
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6">
          {step === 1 && (
            <div className="space-y-4">
              <div className="rounded-2xl p-4" style={cardStyle}>
                <p className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-slate-400">
                  Step 1
                </p>
                <h3
                  className="text-[15px] font-semibold tracking-tight text-slate-900"
                  style={{ letterSpacing: '-0.01em' }}
                >
                  {t('dashboard.bulkModal.step1Title')}
                </h3>
                <p className="mt-1 text-[12.5px] font-medium leading-snug text-slate-500">
                  {t('dashboard.bulkModal.step1Body')}
                </p>
                <button
                  type="button"
                  onClick={downloadTemplate}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11.5px] font-semibold transition-transform active:scale-95"
                  style={{
                    background: 'rgba(255,107,53,0.10)',
                    color: '#EA580C',
                    border: '1px solid rgba(255,107,53,0.20)',
                  }}
                >
                  <svg
                    width="12"
                    height="12"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden
                  >
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3" />
                  </svg>
                  {t('dashboard.bulkModal.downloadTemplate')}
                </button>
              </div>

              <label
                htmlFor="bulk-csv-file"
                className="block cursor-pointer rounded-2xl p-6 text-center transition-all active:scale-[0.99]"
                style={{
                  background: file
                    ? 'linear-gradient(180deg, #FFF7F2, #FFFFFF)'
                    : 'rgba(15,23,42,0.025)',
                  border: `1.5px dashed ${file ? '#FF6B35' : 'rgba(15,23,42,0.18)'}`,
                }}
              >
                <span
                  className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-2xl"
                  style={{
                    background: file
                      ? 'linear-gradient(135deg, #FF8456, #FF6B35)'
                      : 'rgba(15,23,42,0.05)',
                    color: file ? '#FFFFFF' : '#475569',
                    boxShadow: file ? '0 10px 22px -10px rgba(255,107,53,0.45)' : 'none',
                  }}
                >
                  <svg
                    width="22"
                    height="22"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.9"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden
                  >
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12" />
                  </svg>
                </span>
                <p
                  className="text-[13.5px] font-semibold tracking-tight text-slate-900"
                  style={{ letterSpacing: '-0.01em' }}
                >
                  {file ? file.name : 'Tap to choose a CSV file'}
                </p>
                <p className="mt-1 text-[11.5px] font-medium text-slate-500">
                  {file
                    ? `${(file.size / 1024).toFixed(1)} KB · CSV`
                    : 'Supports the Reride template'}
                </p>
                <input
                  id="bulk-csv-file"
                  type="file"
                  accept=".csv"
                  onChange={handleFileChange}
                  className="sr-only"
                />
              </label>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div className="rounded-2xl p-4" style={cardStyle}>
                <p className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-slate-400">
                  Step 2
                </p>
                <h3
                  className="text-[15px] font-semibold tracking-tight text-slate-900"
                  style={{ letterSpacing: '-0.01em' }}
                >
                  {t('dashboard.bulkModal.step2Title')}
                </h3>
                <div className="mt-3 grid grid-cols-2 gap-2.5">
                  <div
                    className="rounded-xl p-3"
                    style={{
                      background: 'rgba(16,185,129,0.08)',
                      border: '1px solid rgba(16,185,129,0.18)',
                    }}
                  >
                    <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-emerald-700">
                      Ready
                    </p>
                    <p
                      className="mt-0.5 text-[20px] font-bold tracking-tight text-emerald-700"
                      style={{ letterSpacing: '-0.02em' }}
                    >
                      {parsedData.length}
                    </p>
                    <p className="text-[10.5px] font-medium text-emerald-700/70">
                      {t('dashboard.bulkModal.readyCount', { count: parsedData.length })}
                    </p>
                  </div>
                  <div
                    className="rounded-xl p-3"
                    style={{
                      background:
                        errors.length > 0 ? 'rgba(220,38,38,0.06)' : 'rgba(15,23,42,0.04)',
                      border: `1px solid ${errors.length > 0 ? 'rgba(220,38,38,0.20)' : 'rgba(15,23,42,0.06)'}`,
                    }}
                  >
                    <p
                      className="text-[10px] font-bold uppercase tracking-[0.16em]"
                      style={{ color: errors.length > 0 ? '#B91C1C' : '#475569' }}
                    >
                      Skipped
                    </p>
                    <p
                      className="mt-0.5 text-[20px] font-bold tracking-tight"
                      style={{
                        color: errors.length > 0 ? '#B91C1C' : '#475569',
                        letterSpacing: '-0.02em',
                      }}
                    >
                      {errors.length}
                    </p>
                    <p
                      className="text-[10.5px] font-medium"
                      style={{ color: errors.length > 0 ? '#B91C1C99' : '#64748B' }}
                    >
                      {errors.length > 0
                        ? t('dashboard.bulkModal.errorsSkipped', { count: errors.length })
                        : 'No issues'}
                    </p>
                  </div>
                </div>
              </div>

              {errors.length > 0 && (
                <details
                  className="rounded-2xl p-3"
                  style={{ background: '#FFFFFF', border: '1px solid rgba(220,38,38,0.18)' }}
                >
                  <summary className="cursor-pointer px-1 text-[12.5px] font-semibold text-rose-700">
                    {t('dashboard.bulkModal.viewErrors')}
                  </summary>
                  <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto px-1">
                    {errors.map((err, i) => (
                      <li key={i} className="text-[11.5px] font-medium leading-snug text-rose-700">
                        • {err}
                      </li>
                    ))}
                  </ul>
                </details>
              )}

              <p className="px-1 text-[12px] font-medium leading-snug text-slate-500">
                {t('dashboard.bulkModal.confirmHint', { count: parsedData.length })}
              </p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          className="flex shrink-0 gap-2.5 px-5 py-3.5 sm:px-6"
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
            className="inline-flex flex-1 items-center justify-center rounded-2xl py-3 text-[13px] font-semibold text-slate-700 transition-transform active:scale-[0.98]"
            style={{ background: 'rgba(15,23,42,0.04)', border: '1px solid rgba(15,23,42,0.06)' }}
          >
            {t('dashboard.bulkModal.cancel')}
          </button>
          {step === 1 && (
            <button
              type="button"
              onClick={handleParseAndValidate}
              disabled={!file}
              className="inline-flex flex-[1.4] items-center justify-center rounded-2xl py-3 text-[13px] font-semibold text-white transition-transform active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
              style={{
                background: file
                  ? 'linear-gradient(135deg, #FF8456 0%, #FF6B35 100%)'
                  : 'linear-gradient(135deg, #14141C 0%, #0B0B11 100%)',
                border: '1px solid rgba(255,255,255,0.06)',
                boxShadow: file
                  ? '0 14px 30px -12px rgba(255,107,53,0.45)'
                  : '0 14px 30px -14px rgba(11,11,15,0.55)',
              }}
            >
              {t('dashboard.bulkModal.nextReview')}
            </button>
          )}
          {step === 2 && (
            <button
              type="button"
              onClick={handleConfirm}
              className="inline-flex flex-[1.4] items-center justify-center rounded-2xl py-3 text-[13px] font-semibold text-white transition-transform active:scale-[0.98]"
              style={{
                background: 'linear-gradient(135deg, #FF8456 0%, #FF6B35 100%)',
                border: '1px solid rgba(255,255,255,0.06)',
                boxShadow: '0 14px 30px -12px rgba(255,107,53,0.45)',
              }}
            >
              {t('dashboard.bulkModal.confirmUpload')}
            </button>
          )}
        </div>
      </div>
    </div>
  );

  if (typeof document === 'undefined') {
    return modalContent;
  }

  return createPortal(modalContent, document.body);
};

export default BulkUploadModal;
