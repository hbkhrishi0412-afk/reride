import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { User } from '../../types';
import {
  PARKING_AMENITIES,
  PARKING_SPOT_TYPES,
  PARKING_VEHICLE_TYPES,
  type ParkingAmenity,
  type ParkingSpotOwner,
  type ParkingSpotType,
  type ParkingVehicleType,
} from '../../types/parking';
import {
  createSpot,
  fetchMySpots,
  geocodeAddress,
  updateSpot,
  uploadParkingPhoto,
  type SpotPayload,
} from '../../services/parkingService';
import { validateImageFile } from '../../services/imageUploadService';
import { formatMinuteOfDay } from '../../utils/parkingPricing';
import { areasFor, serviceCityFor } from '../../utils/parkingAreas';
import { getCurrentPositionUnified } from '../../utils/getCurrentPositionUnified';
import { fetchReverseGeocode } from '../../utils/reverseGeocode';
import ParkingMapPicker from './ParkingMapPicker';
import {
  AMENITY_LABEL,
  DAY_LABELS,
  EmptyState,
  ErrorNote,
  SPOT_TYPE_LABEL,
  Spinner,
  TIME_OPTIONS,
  errMsg,
  field,
  ghostBtn,
  labelCls,
  primaryBtn,
  toggle,
  useParkingToast,
} from './parkingUi';

interface Props {
  currentUser: User | null;
  onLogin: () => void;
}

interface Form {
  spotType: ParkingSpotType | '';
  vehicleTypes: ParkingVehicleType[];
  title: string;
  description: string;
  amenities: ParkingAmenity[];
  addressLine: string;
  locality: string;
  city: string;
  state: string;
  pincode: string;
  lat: number | null;
  lng: number | null;
  photos: string[];
  accessInstructions: string;
  offerHourly: boolean;
  hourlyPrice: string;
  offerMonthly: boolean;
  monthlyPrice: string;
  availDays: number[];
  availStart: number;
  availEnd: number;
  ownerPhone: string;
  proofUrl: string;
  ownerConfirmedPermission: boolean;
}

type GeoHit = Awaited<ReturnType<typeof geocodeAddress>>[number];

const STEPS = ['Your spot', 'Location & photos', 'Price & hours', 'Verify & publish'];
const END_OPTIONS = TIME_OPTIONS.map(m => m + 30);
const needsProof = (t: Form['spotType']) => t === 'society' || t === 'office';

const blank = (user: User | null): Form => ({
  spotType: '',
  vehicleTypes: ['car'],
  title: '',
  description: '',
  amenities: [],
  addressLine: '',
  locality: '',
  city: '',
  state: '',
  pincode: '',
  lat: null,
  lng: null,
  photos: [],
  accessInstructions: '',
  offerHourly: true,
  hourlyPrice: '',
  offerMonthly: false,
  monthlyPrice: '',
  availDays: [0, 1, 2, 3, 4, 5, 6],
  availStart: 0,
  availEnd: 1440,
  ownerPhone: user?.mobile || '',
  proofUrl: '',
  ownerConfirmedPermission: false,
});

const fromSpot = (s: ParkingSpotOwner): Form => ({
  spotType: s.spotType,
  vehicleTypes: s.vehicleTypes,
  title: s.title,
  description: s.description,
  amenities: s.amenities,
  addressLine: s.addressLine,
  locality: s.locality,
  city: s.city,
  state: '',
  pincode: s.pincode,
  lat: s.lat,
  lng: s.lng,
  photos: s.photos,
  accessInstructions: s.accessInstructions,
  offerHourly: s.hourlyPrice != null,
  hourlyPrice: s.hourlyPrice != null ? String(s.hourlyPrice) : '',
  offerMonthly: s.monthlyPrice != null,
  monthlyPrice: s.monthlyPrice != null ? String(s.monthlyPrice) : '',
  availDays: s.availDays,
  availStart: s.availStartMin,
  availEnd: s.availEndMin,
  ownerPhone: s.ownerPhone,
  proofUrl: s.proofUrl,
  ownerConfirmedPermission: true,
});

function joinUnique(parts: Array<string | undefined>): string {
  const out: string[] = [];
  for (const raw of parts) {
    const s = raw?.trim();
    if (s && !out.some(x => x.toLowerCase() === s.toLowerCase())) out.push(s);
  }
  return out.join(', ');
}

function matchArea(city: string, detected: string): string {
  const clean = detected.trim();
  if (!clean) return '';
  const fixed = areasFor(city);
  return fixed.find(a => a.toLowerCase() === clean.toLowerCase()) || clean;
}

const ParkingListSpot: React.FC<Props> = ({ currentUser, onLogin }) => {
  const navigate = useNavigate();
  const toast = useParkingToast();
  const [sp] = useSearchParams();
  const editId = sp.get('edit');

  const [form, setForm] = useState<Form>(() => blank(currentUser));
  const [step, setStep] = useState(0);
  const [loading, setLoading] = useState(!!editId);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [geoQuery, setGeoQuery] = useState('');
  // Suggestions for the query they belong to; hidden automatically once the query changes.
  const [geo, setGeo] = useState<{ q: string; items: GeoHit[] } | null>(null);
  const [geoBusy, setGeoBusy] = useState(false);
  const [pinLookup, setPinLookup] = useState<'idle' | 'loading' | 'failed'>('idle');
  const skipGeoSearchRef = useRef<string | null>(null);
  const reverseAbortRef = useRef<AbortController | null>(null);
  const geoBoxRef = useRef<HTMLDivElement | null>(null);

  const set = <K extends keyof Form>(key: K, value: Form[K]) =>
    setForm(f => ({ ...f, [key]: value }));

  useEffect(() => {
    if (!editId || !currentUser) return;
    let cancelled = false;
    fetchMySpots()
      .then(r => {
        const found = r.spots.find(s => s.id === editId);
        if (!cancelled && found) setForm(fromSpot(found));
        else if (!cancelled) setError('We could not find that listing.');
      })
      .catch(e => !cancelled && setError(errMsg(e)))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [editId, currentUser]);

  // Suggest as you type. 400 ms debounce keeps us well inside the server's 30 lookups/min/IP limit.
  // (Hooks must stay above the early returns below.)
  useEffect(() => {
    const q = geoQuery.trim();
    if (q.length < 3 || (skipGeoSearchRef.current !== null && q === skipGeoSearchRef.current)) {
      setGeo(null);
      setGeoBusy(false);
      return;
    }
    skipGeoSearchRef.current = null;
    let cancelled = false;
    setGeoBusy(true);
    const t = setTimeout(() => {
      geocodeAddress(q)
        .then(items => {
          if (!cancelled) setGeo({ q, items });
        })
        .catch(e => {
          if (!cancelled) {
            setGeo({ q, items: [] });
            setError(errMsg(e));
          }
        })
        .finally(() => {
          if (!cancelled) setGeoBusy(false);
        });
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [geoQuery]);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (geoBoxRef.current && !geoBoxRef.current.contains(e.target as Node)) setGeo(null);
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      reverseAbortRef.current?.abort();
    };
  }, []);

  if (!currentUser) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16">
        <EmptyState
          title="Sign in to list your spot"
          body="It takes about 3 minutes. We use your account to keep renters and owners safe."
          action={
            <button type="button" className={primaryBtn} onClick={onLogin}>
              Sign in or create an account
            </button>
          }
        />
      </div>
    );
  }
  if (loading)
    return (
      <div className="flex justify-center py-32">
        <Spinner className="h-8 w-8" />
      </div>
    );

  const fixedAreas = areasFor(form.city);
  const hourly = form.offerHourly ? Number(form.hourlyPrice) : null;
  const monthly = form.offerMonthly ? Number(form.monthlyPrice) : null;
  const all24 = form.availStart === 0 && form.availEnd === 1440;

  const stepError = (s: number): string | null => {
    if (s === 0) {
      if (!form.spotType) return 'Choose what kind of spot this is.';
      if (!form.vehicleTypes.length) return 'Choose at least one vehicle type.';
      if (form.title.trim().length < 3) return 'Give your spot a short title.';
    }
    if (s === 1) {
      if (form.addressLine.trim().length < 5) return 'Enter the full address.';
      if (!serviceCityFor(form.city)) return 'We only list spots in Hyderabad city for now.';
      if (fixedAreas.length && !form.locality) return 'Choose the area from the list.';
      if (form.pincode && !/^\d{6}$/.test(form.pincode)) return 'Pincode must be 6 digits.';
      if (!form.photos.length) return 'Add at least one photo of the spot.';
    }
    if (s === 2) {
      if (!form.offerHourly && !form.offerMonthly) return 'Offer hourly, monthly, or both.';
      if (form.offerHourly && !(Number.isInteger(hourly) && hourly! >= 5 && hourly! <= 5000))
        return 'Hourly price must be a whole number from ₹5 to ₹5,000.';
      if (
        form.offerMonthly &&
        !(Number.isInteger(monthly) && monthly! >= 100 && monthly! <= 100000)
      )
        return 'Monthly price must be a whole number from ₹100 to ₹1,00,000.';
      if (!form.availDays.length) return 'Choose at least one available day.';
      if (form.offerHourly && form.availEnd <= form.availStart)
        return 'End time must be after start time.';
    }
    if (s === 3) {
      if (form.ownerPhone.replace(/\D/g, '').length < 10)
        return 'Enter a valid 10-digit mobile number.';
      if (needsProof(form.spotType) && !form.proofUrl)
        return 'Upload proof of permission for society and office spots.';
      if (!form.ownerConfirmedPermission)
        return 'Please confirm you have the right to rent out this spot.';
    }
    return null;
  };

  const next = () => {
    const e = stepError(step);
    setError(e);
    if (!e) setStep(s => s + 1);
  };

  const upload = async (files: FileList | null, kind: 'photos' | 'proof') => {
    if (!files?.length) return;
    setError(null);
    setUploading(true);
    try {
      const picked = Array.from(files).slice(0, kind === 'photos' ? 6 - form.photos.length : 1);
      const urls: string[] = [];
      for (const f of picked) {
        const v = validateImageFile(f);
        if (!v.valid) throw new Error(v.error);
        urls.push(await uploadParkingPhoto(f, currentUser.email));
      }
      if (kind === 'photos') set('photos', [...form.photos, ...urls]);
      else if (urls[0]) set('proofUrl', urls[0]);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setUploading(false);
    }
  };

  const pickHit = (r: GeoHit) => {
    reverseAbortRef.current?.abort();
    const label = r.displayName.trim();
    skipGeoSearchRef.current = label;
    setGeoQuery(label);
    setGeo(null);
    setPinLookup('idle');
    const pin = (r.postcode || '').replace(/\D/g, '').slice(0, 6);
    setForm(f => {
      const nextCity = r.city || f.city;
      const nextLocality = r.locality ? matchArea(nextCity, r.locality) : f.locality;
      return {
        ...f,
        lat: r.lat,
        lng: r.lon,
        city: nextCity,
        state: r.state || f.state,
        locality: nextLocality,
        pincode: pin.length === 6 ? pin : f.pincode,
        addressLine: label || f.addressLine,
      };
    });
  };

  const pickCoords = (lat: number, lng: number) => {
    reverseAbortRef.current?.abort();
    const ac = new AbortController();
    reverseAbortRef.current = ac;

    setForm(f => ({ ...f, lat, lng }));
    setGeo(null);
    setPinLookup('loading');

    void fetchReverseGeocode(lat, lng, ac.signal)
      .then(({ address: addr, displayName }) => {
        if (ac.signal.aborted) return;
        const detectedCity =
          addr.city ||
          addr.town ||
          addr.municipality ||
          addr.city_district ||
          addr.state_district ||
          addr.county ||
          '';
        const detectedLocality =
          addr.suburb ||
          addr.neighbourhood ||
          addr.quarter ||
          addr.locality ||
          addr.village ||
          addr.hamlet ||
          addr.residential ||
          '';
        const cleanDisplay = displayName.replace(/,\s*India$/i, '').trim();
        const street =
          joinUnique([
            addr.amenity || addr.building || addr.house_number,
            addr.road || addr.pedestrian || addr.residential,
            detectedLocality,
          ]) || cleanDisplay;
        const pin = (addr.postcode || '').replace(/\D/g, '').slice(0, 6);
        const searchLabel = cleanDisplay || joinUnique([street, detectedCity, addr.state, pin]);

        if (!searchLabel && !detectedCity && !street) {
          setPinLookup('failed');
          return;
        }

        if (searchLabel) {
          skipGeoSearchRef.current = searchLabel;
          setGeoQuery(searchLabel);
        }
        setForm(f => {
          const nextCity =
            (detectedCity ? serviceCityFor(detectedCity) || detectedCity : '') || f.city;
          const nextLocality = detectedLocality
            ? matchArea(nextCity, detectedLocality)
            : f.locality;
          return {
            ...f,
            city: nextCity,
            state: addr.state || f.state,
            pincode: pin.length === 6 ? pin : f.pincode,
            locality: nextLocality,
            addressLine: street || f.addressLine,
          };
        });
        setPinLookup('idle');
      })
      .catch(err => {
        if (ac.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) return;
        setPinLookup('failed');
      });
  };

  const useMyLocation = async () => {
    setError(null);
    try {
      const pos = await getCurrentPositionUnified();
      pickCoords(pos.coords.latitude, pos.coords.longitude);
    } catch {
      setError(
        'We could not read your location. Allow location access, search, or drop a pin on the map.'
      );
    }
  };

  const submit = async () => {
    const e = [0, 1, 2, 3].map(stepError).find(Boolean) ?? null;
    if (e) return setError(e);
    setSaving(true);
    setError(null);
    const payload: SpotPayload = {
      spotType: form.spotType as ParkingSpotType,
      vehicleTypes: form.vehicleTypes,
      title: form.title,
      description: form.description,
      amenities: form.amenities,
      addressLine: form.addressLine,
      locality: form.locality,
      city: form.city,
      pincode: form.pincode,
      lat: form.lat,
      lng: form.lng,
      photos: form.photos,
      accessInstructions: form.accessInstructions,
      hourlyPrice: hourly,
      monthlyPrice: monthly,
      availDays: form.availDays,
      availStartMin: form.availStart,
      availEndMin: form.availEnd,
      ownerPhone: form.ownerPhone,
      proofUrl: form.proofUrl,
      state: form.state,
      ownerConfirmedPermission: form.ownerConfirmedPermission,
    };
    try {
      const saved = editId
        ? await updateSpot({ ...payload, id: editId })
        : await createSpot(payload);
      toast(
        saved.spot.status === 'pending_review'
          ? editId
            ? 'Listing updated and sent for review. It will appear in search once approved.'
            : 'Submitted for review. We will notify you once it is live.'
          : 'Listing updated.',
        'success'
      );
      navigate('/parking/my?tab=spots');
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl px-4 py-6 md:py-10">
      <button
        type="button"
        onClick={() => navigate('/parking')}
        className="mb-4 text-sm font-semibold text-orange-600 hover:underline"
      >
        ← Parking
      </button>
      <h1 className="text-2xl font-extrabold tracking-tight text-gray-900 md:text-3xl">
        {editId ? 'Edit your listing' : 'List your parking spot'}
      </h1>
      <p className="mt-1 text-gray-600">
        Free to list. No commission: renters pay you directly at the spot.
      </p>

      <ol className="mt-6 flex gap-2" aria-label="Progress">
        {STEPS.map((label, i) => (
          <li key={label} className="flex-1" aria-current={i === step ? 'step' : undefined}>
            <div className={`h-1.5 rounded-full ${i <= step ? 'bg-orange-500' : 'bg-gray-200'}`} />
            <span
              className={`mt-1.5 block text-xs font-semibold ${i === step ? 'text-orange-600' : 'text-gray-500'}`}
            >
              {i + 1}. {label}
            </span>
          </li>
        ))}
      </ol>

      <div className="mt-6 space-y-5 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm md:p-7">
        {step === 0 && (
          <>
            <fieldset>
              <legend className={labelCls}>What kind of spot is it?</legend>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {PARKING_SPOT_TYPES.map(t => (
                  <button
                    key={t}
                    type="button"
                    aria-pressed={form.spotType === t}
                    onClick={() => set('spotType', t)}
                    className={`rounded-xl border-2 px-3 py-3 text-sm font-semibold transition ${form.spotType === t ? 'border-orange-500 bg-orange-50 text-orange-700' : 'border-gray-200 text-gray-700 hover:border-gray-300'}`}
                  >
                    {SPOT_TYPE_LABEL[t]}
                  </button>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend className={labelCls}>Which vehicles fit?</legend>
              <div className="flex gap-3">
                {PARKING_VEHICLE_TYPES.map(v => (
                  <label
                    key={v}
                    className={`flex cursor-pointer items-center gap-2 rounded-xl border-2 px-4 py-2.5 text-sm font-semibold capitalize ${form.vehicleTypes.includes(v) ? 'border-orange-500 bg-orange-50 text-orange-700' : 'border-gray-200 text-gray-700'}`}
                  >
                    <input
                      type="checkbox"
                      className="accent-orange-500"
                      checked={form.vehicleTypes.includes(v)}
                      onChange={() => set('vehicleTypes', toggle(form.vehicleTypes, v))}
                    />
                    {v}
                  </label>
                ))}
              </div>
            </fieldset>
            <div>
              <label htmlFor="ls-title" className={labelCls}>
                Title
              </label>
              <input
                id="ls-title"
                className={field}
                maxLength={120}
                placeholder="e.g. Covered slot near Indiranagar Metro"
                value={form.title}
                onChange={e => set('title', e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="ls-desc" className={labelCls}>
                Description <span className="font-normal text-gray-500">(optional)</span>
              </label>
              <textarea
                id="ls-desc"
                rows={3}
                className={field}
                maxLength={1000}
                placeholder="Size of the spot, how to find it, anything renters should know."
                value={form.description}
                onChange={e => set('description', e.target.value)}
              />
            </div>
            <fieldset>
              <legend className={labelCls}>Amenities</legend>
              <div className="flex flex-wrap gap-2">
                {PARKING_AMENITIES.map(a => (
                  <button
                    key={a}
                    type="button"
                    aria-pressed={form.amenities.includes(a)}
                    onClick={() => set('amenities', toggle(form.amenities, a))}
                    className={`rounded-full border px-3.5 py-1.5 text-sm font-medium ${form.amenities.includes(a) ? 'border-orange-500 bg-orange-50 text-orange-700' : 'border-gray-300 text-gray-700 hover:bg-gray-50'}`}
                  >
                    {AMENITY_LABEL[a]}
                  </button>
                ))}
              </div>
            </fieldset>
          </>
        )}

        {step === 1 && (
          <>
            <div>
              <label htmlFor="ls-geo" className={labelCls}>
                Find your location
              </label>
              <div className="relative" ref={geoBoxRef}>
                <input
                  id="ls-geo"
                  role="combobox"
                  aria-expanded={!!geo?.items.length}
                  aria-controls="ls-geo-list"
                  autoComplete="off"
                  className={`${field} pr-9`}
                  placeholder="Start typing your building, area or city"
                  value={geoQuery}
                  onChange={e => {
                    skipGeoSearchRef.current = null;
                    setGeoQuery(e.target.value);
                  }}
                  onKeyDown={e => {
                    if (e.key === 'Escape') setGeo(null);
                  }}
                />
                {geoBusy ? (
                  <Spinner className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2" />
                ) : geoQuery ? (
                  <button
                    type="button"
                    aria-label="Clear location search"
                    onClick={() => {
                      skipGeoSearchRef.current = null;
                      setGeoQuery('');
                      setGeo(null);
                    }}
                    className="absolute right-2.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-gray-400 hover:bg-gray-100 hover:text-gray-700"
                  >
                    ×
                  </button>
                ) : null}
                {geo && geo.q === geoQuery.trim() && (
                  <ul
                    id="ls-geo-list"
                    role="listbox"
                    className="absolute z-[1100] mt-1 max-h-72 w-full overflow-y-auto rounded-xl border border-gray-200 bg-white shadow-lg"
                  >
                    {geo.items.map(r => (
                      <li key={`${r.lat},${r.lon}`} role="option" aria-selected={false}>
                        <button
                          type="button"
                          className="w-full px-3 py-2.5 text-left text-sm text-gray-800 hover:bg-orange-50"
                          onClick={() => pickHit(r)}
                        >
                          {r.displayName}
                        </button>
                      </li>
                    ))}
                    {!geo.items.length && (
                      <li className="px-3 py-2.5 text-sm text-gray-500">
                        No matches. Try a nearby area or drop a pin on the map below.
                      </li>
                    )}
                  </ul>
                )}
              </div>
              <button
                type="button"
                onClick={() => void useMyLocation()}
                className="mt-2 text-sm font-semibold text-orange-600 hover:underline"
              >
                Use my current location
              </button>
              {form.lat != null && [form.locality, form.city].some(Boolean) && (
                <p className="mt-2 text-sm font-semibold text-gray-900">
                  {[form.locality, form.city].filter(Boolean).join(', ')}
                </p>
              )}
              <ParkingMapPicker
                lat={form.lat}
                lng={form.lng}
                city={form.city}
                onPick={pickCoords}
              />
              {pinLookup === 'loading' && (
                <p className="mt-2 flex items-center gap-2 text-sm text-gray-600">
                  <Spinner className="h-3.5 w-3.5" /> Finding address for pinned location…
                </p>
              )}
              {form.lat != null && form.lng != null && pinLookup === 'idle' && (
                <p className="mt-2 text-sm font-medium text-emerald-700">
                  Location pinned ({form.lat.toFixed(4)}, {form.lng.toFixed(4)}). Renters only see
                  an approximate area until they book.
                </p>
              )}
              {form.lat != null && form.lng != null && pinLookup === 'failed' && (
                <p className="mt-2 text-sm text-amber-700">
                  Location pinned ({form.lat.toFixed(4)}, {form.lng.toFixed(4)}). We couldn&apos;t
                  look up the address automatically — please enter it below.
                </p>
              )}
            </div>
            <div>
              <label htmlFor="ls-addr" className={labelCls}>
                Full address
              </label>
              <input
                id="ls-addr"
                className={field}
                placeholder="Flat/building, street"
                maxLength={200}
                value={form.addressLine}
                onChange={e => set('addressLine', e.target.value)}
                autoComplete="street-address"
              />
              <p className="mt-1 text-xs text-gray-500">
                Private. Shared only with renters who have paid.
              </p>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="ls-loc" className={labelCls}>
                  Area / locality
                </label>
                {fixedAreas.length ? (
                  <select
                    id="ls-loc"
                    className={field}
                    value={form.locality}
                    onChange={e => set('locality', e.target.value)}
                  >
                    <option value="">Choose area</option>
                    {[...new Set([...fixedAreas, form.locality].filter(Boolean))].map(a => (
                      <option key={a} value={a}>
                        {a}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    id="ls-loc"
                    className={field}
                    maxLength={80}
                    value={form.locality}
                    onChange={e => set('locality', e.target.value)}
                    placeholder="Indiranagar"
                  />
                )}
              </div>
              <div>
                <label htmlFor="ls-city" className={labelCls}>
                  City
                </label>
                <input
                  id="ls-city"
                  className={field}
                  maxLength={60}
                  value={form.city}
                  onChange={e => set('city', e.target.value)}
                  placeholder="Hyderabad"
                />
              </div>
              <div>
                <label htmlFor="ls-pin" className={labelCls}>
                  Pincode
                </label>
                <input
                  id="ls-pin"
                  className={field}
                  inputMode="numeric"
                  maxLength={6}
                  value={form.pincode}
                  onChange={e => set('pincode', e.target.value.replace(/\D/g, ''))}
                  placeholder="560038"
                />
              </div>
            </div>
            <div>
              <span className={labelCls}>
                Photos <span className="font-normal text-gray-500">({form.photos.length}/6)</span>
              </span>
              <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
                {form.photos.map((p, i) => (
                  <div
                    key={p}
                    className="relative aspect-square overflow-hidden rounded-xl bg-gray-100"
                  >
                    <img
                      src={p}
                      alt={`Spot photo ${i + 1}`}
                      className="h-full w-full object-cover"
                    />
                    <button
                      type="button"
                      aria-label={`Remove photo ${i + 1}`}
                      onClick={() =>
                        set(
                          'photos',
                          form.photos.filter(x => x !== p)
                        )
                      }
                      className="absolute right-1 top-1 flex h-7 w-7 items-center justify-center rounded-full bg-black/70 text-white hover:bg-black"
                    >
                      ×
                    </button>
                  </div>
                ))}
                {form.photos.length < 6 && (
                  <label className="flex aspect-square cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-gray-300 text-sm font-semibold text-gray-600 hover:border-orange-400 hover:text-orange-600">
                    {uploading ? (
                      <Spinner />
                    ) : (
                      <>
                        <span className="text-2xl leading-none">+</span>Add photo
                      </>
                    )}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      multiple
                      className="sr-only"
                      disabled={uploading}
                      onChange={e => {
                        void upload(e.target.files, 'photos');
                        e.target.value = '';
                      }}
                    />
                  </label>
                )}
              </div>
            </div>
            <div>
              <label htmlFor="ls-access" className={labelCls}>
                Access instructions{' '}
                <span className="font-normal text-gray-500">(shown after booking)</span>
              </label>
              <textarea
                id="ls-access"
                rows={2}
                className={field}
                maxLength={500}
                placeholder="Gate number, which block, where to park, guard name…"
                value={form.accessInstructions}
                onChange={e => set('accessInstructions', e.target.value)}
              />
            </div>
          </>
        )}

        {step === 2 && (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <div
                className={`rounded-xl border-2 p-4 ${form.offerHourly ? 'border-orange-500 bg-orange-50/50' : 'border-gray-200'}`}
              >
                <label className="flex cursor-pointer items-center gap-2 font-semibold text-gray-900">
                  <input
                    type="checkbox"
                    className="accent-orange-500"
                    checked={form.offerHourly}
                    onChange={e => set('offerHourly', e.target.checked)}
                  />{' '}
                  Hourly
                </label>
                {form.offerHourly && (
                  <div className="mt-3">
                    <label htmlFor="ls-hr" className="sr-only">
                      Price per hour in rupees
                    </label>
                    <div className="flex items-center gap-2">
                      <span className="text-lg font-bold">₹</span>
                      <input
                        id="ls-hr"
                        inputMode="numeric"
                        className={field}
                        placeholder="40"
                        value={form.hourlyPrice}
                        onChange={e => set('hourlyPrice', e.target.value.replace(/\D/g, ''))}
                      />
                      <span className="text-sm text-gray-600">/hr</span>
                    </div>
                  </div>
                )}
              </div>
              <div
                className={`rounded-xl border-2 p-4 ${form.offerMonthly ? 'border-orange-500 bg-orange-50/50' : 'border-gray-200'}`}
              >
                <label className="flex cursor-pointer items-center gap-2 font-semibold text-gray-900">
                  <input
                    type="checkbox"
                    className="accent-orange-500"
                    checked={form.offerMonthly}
                    onChange={e => set('offerMonthly', e.target.checked)}
                  />{' '}
                  Monthly
                </label>
                {form.offerMonthly && (
                  <div className="mt-3">
                    <label htmlFor="ls-mo" className="sr-only">
                      Price per month in rupees
                    </label>
                    <div className="flex items-center gap-2">
                      <span className="text-lg font-bold">₹</span>
                      <input
                        id="ls-mo"
                        inputMode="numeric"
                        className={field}
                        placeholder="2500"
                        value={form.monthlyPrice}
                        onChange={e => set('monthlyPrice', e.target.value.replace(/\D/g, ''))}
                      />
                      <span className="text-sm text-gray-600">/mo</span>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <fieldset>
              <legend className={labelCls}>Days open</legend>
              <p className="mb-2 text-sm text-gray-600">Tap a day to turn it on or off.</p>
              <div className="flex flex-wrap gap-2">
                {DAY_LABELS.map((d, i) => (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={form.availDays.includes(i)}
                    onClick={() => set('availDays', toggle(form.availDays, i).sort())}
                    className={`h-11 w-14 rounded-xl border-2 text-sm font-semibold ${form.availDays.includes(i) ? 'border-orange-500 bg-orange-50 text-orange-700' : 'border-gray-200 text-gray-600'}`}
                  >
                    {d}
                  </button>
                ))}
              </div>
            </fieldset>
            {form.offerHourly ? (
              <div>
                <p className="font-semibold text-gray-900">Hourly booking hours</p>
                <div className="mt-2 grid grid-cols-2 gap-3">
                  {(
                    [
                      [true, 'Open 24 hours'],
                      [false, 'Specific hours'],
                    ] as const
                  ).map(([is24, text]) => (
                    <button
                      key={text}
                      type="button"
                      aria-pressed={all24 === is24}
                      onClick={() => {
                        if (all24 !== is24)
                          setForm(f => ({
                            ...f,
                            availStart: is24 ? 0 : 360,
                            availEnd: is24 ? 1440 : 1320,
                          }));
                      }}
                      className={`rounded-xl border-2 px-3 py-2.5 text-sm font-semibold ${all24 === is24 ? 'border-orange-500 bg-orange-50 text-orange-700' : 'border-gray-200 text-gray-600'}`}
                    >
                      {text}
                    </button>
                  ))}
                </div>
                {!all24 && (
                  <div className="mt-3 grid grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="ls-from" className={labelCls}>
                        Start time
                      </label>
                      <select
                        id="ls-from"
                        className={field}
                        value={form.availStart}
                        onChange={e => set('availStart', Number(e.target.value))}
                      >
                        {TIME_OPTIONS.map(m => (
                          <option key={m} value={m}>
                            {formatMinuteOfDay(m)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="ls-to" className={labelCls}>
                        End time
                      </label>
                      <select
                        id="ls-to"
                        className={field}
                        value={form.availEnd}
                        onChange={e => set('availEnd', Number(e.target.value))}
                      >
                        {END_OPTIONS.map(m => (
                          <option key={m} value={m}>
                            {m === 1440 ? 'Midnight' : formatMinuteOfDay(m)}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}
                <p className="mt-2 text-sm text-gray-600">
                  {all24
                    ? 'Hourly renters can book at any time of day.'
                    : 'Hourly renters can only book within these hours.'}
                </p>
              </div>
            ) : (
              <p className="text-sm text-gray-600">
                Monthly renters reserve the spot for the full month, so you don&apos;t need to set
                hours.
              </p>
            )}
          </>
        )}

        {step === 3 && (
          <>
            <div>
              <label htmlFor="ls-phone" className={labelCls}>
                Your mobile number
              </label>
              <input
                id="ls-phone"
                type="tel"
                inputMode="numeric"
                className={field}
                maxLength={14}
                value={form.ownerPhone}
                onChange={e => set('ownerPhone', e.target.value)}
                placeholder="10-digit mobile"
                autoComplete="tel"
              />
              <p className="mt-1 text-xs text-gray-500">
                Shared with a renter only after they have paid, so you can coordinate arrival.
              </p>
            </div>

            <div>
              <span className={labelCls}>
                Proof of permission{' '}
                {needsProof(form.spotType) ? (
                  <span className="text-red-600">*</span>
                ) : (
                  <span className="font-normal text-gray-500">(recommended)</span>
                )}
              </span>
              <p className="mb-2 text-sm text-gray-600">
                {needsProof(form.spotType)
                  ? 'Upload a photo of your society NOC / committee letter, or an office permission letter, allowing you to rent this spot.'
                  : 'A photo of your parking allotment or property document helps us verify you faster.'}
              </p>
              {form.proofUrl ? (
                <div className="flex items-center gap-3">
                  <img
                    src={form.proofUrl}
                    alt="Uploaded proof"
                    className="h-20 w-20 rounded-lg border object-cover"
                  />
                  <button type="button" className={ghostBtn} onClick={() => set('proofUrl', '')}>
                    Remove
                  </button>
                </div>
              ) : (
                <label className={`${ghostBtn} cursor-pointer`}>
                  {uploading ? 'Uploading…' : 'Upload photo of document'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="sr-only"
                    disabled={uploading}
                    onChange={e => {
                      void upload(e.target.files, 'proof');
                      e.target.value = '';
                    }}
                  />
                </label>
              )}
              <p className="mt-2 text-xs text-gray-500">
                Only ReRide reviewers need this. It is never shown on your listing.
              </p>
            </div>

            <div className="rounded-xl bg-gray-50 p-4 text-sm text-gray-700">
              <p className="font-semibold text-gray-900">{form.title || 'Your spot'}</p>
              <p>
                {SPOT_TYPE_LABEL[form.spotType || 'other']} ·{' '}
                {[form.locality, form.city].filter(Boolean).join(', ')} ·{' '}
                {form.vehicleTypes.join(' & ')}
              </p>
              <p>
                {[
                  hourly ? `₹${hourly}/hr` : null,
                  monthly ? `₹${monthly.toLocaleString('en-IN')}/mo` : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>

            {!editId && (
              <label className="flex cursor-pointer items-start gap-3 text-sm text-gray-800">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 accent-orange-500"
                  checked={form.ownerConfirmedPermission}
                  onChange={e => set('ownerConfirmedPermission', e.target.checked)}
                />
                <span>
                  I own or control this spot and have any permission needed from my society,
                  employer or landlord to rent it out. I accept ReRide&apos;s terms for parking
                  hosts.
                </span>
              </label>
            )}
            <p className="text-xs text-gray-500">
              New and edited listings are reviewed by our team, usually within a day. You will be
              notified.
            </p>
          </>
        )}

        <ErrorNote message={error} />

        <div className="flex items-center justify-between border-t border-gray-100 pt-5">
          <button
            type="button"
            className={ghostBtn}
            disabled={step === 0 || saving}
            onClick={() => {
              setError(null);
              setStep(s => s - 1);
            }}
          >
            Back
          </button>
          {step < STEPS.length - 1 ? (
            <button type="button" className={primaryBtn} onClick={next} disabled={uploading}>
              Continue
            </button>
          ) : (
            <button
              type="button"
              className={primaryBtn}
              onClick={() => void submit()}
              disabled={saving || uploading}
            >
              {saving ? (
                <>
                  <Spinner className="h-4 w-4 text-white" /> Saving…
                </>
              ) : editId ? (
                'Save changes'
              ) : (
                'Submit for review'
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default ParkingListSpot;
