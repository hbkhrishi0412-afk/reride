import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import type { Vehicle } from '../types';
import { getSupabaseClient } from '../lib/supabase.js';
import { VEHICLE_SMALL_CARD_PLACEHOLDER_DATA_URI, getSafeImageSrc } from '../utils/imageUtils';
import {
  enhanceVehicleListing,
  getListingImprovementSuggestions,
  isListingReadyToPublish,
  type ListingEnhancementResult,
} from '../services/listingEnhancementService';
import {
  clearChecklistPhotoByUrl,
  countAiReadyPhotos,
  extractChecklistGalleryUrls,
  getExtraGalleryImages,
  MAX_LISTING_IMAGES,
  mergeListingImages,
} from '../lib/universalChecklist/mediaSync';
import {
  buildVehicleDescription,
  VEHICLE_DESCRIPTION_MAX_LENGTH,
} from '../utils/buildVehicleDescription';
import { useApp } from './AppProvider';
import { ModalBackdrop } from './primitives/Pressable';

interface EditVehicleModalProps {
  vehicle: Vehicle;
  onClose: () => void;
  onSave: (vehicle: Vehicle) => void;
}

type EditFormInputProps = {
  label: string;
  name: keyof Vehicle | string;
  type?: string;
  value: any;
  required?: boolean;
  placeholder?: string;
  error?: string;
  onChange: (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>
  ) => void;
  onBlur: (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => void;
};

const EditFormInput: React.FC<EditFormInputProps> = ({
  label,
  name,
  type = 'text',
  value,
  required = false,
  placeholder,
  error,
  onChange,
  onBlur,
}) => (
  <div>
    <label className="mb-1 block text-sm font-medium text-reride-text-dark dark:text-gray-200">
      {label}
      {required && <span className="ml-1 text-red-500">*</span>}
    </label>
    <input
      type={type}
      name={name as string}
      value={value}
      onChange={onChange}
      onBlur={onBlur}
      required={required}
      placeholder={placeholder}
      className={`mt-1 block w-full rounded-lg border bg-white px-3 py-2 text-reride-text-dark placeholder-gray-400 transition-all duration-200 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-reride-orange dark:bg-gray-800 dark:text-white ${
        error
          ? 'border-red-500 focus:ring-red-500'
          : 'border-gray-200 hover:border-gray-300 dark:border-gray-600 dark:hover:border-gray-500'
      }`}
    />
    {error && <p className="mt-1 text-sm text-red-500">{error}</p>}
  </div>
);

const EditVehicleModal: React.FC<EditVehicleModalProps> = ({ vehicle, onClose, onSave }) => {
  const { addToast } = useApp();
  const [formData, setFormData] = useState<Vehicle>(vehicle);
  const [featureInput, setFeatureInput] = useState('');
  const [activeTab, setActiveTab] = useState<'basic' | 'specs' | 'media'>('basic');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [enhancementResult, setEnhancementResult] = useState<ListingEnhancementResult | null>(null);
  const [isEnhancing, setIsEnhancing] = useState(false);
  const [showEnhancementSummary, setShowEnhancementSummary] = useState(false);
  const enhancementTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const descriptionManualRef = useRef(Boolean(vehicle.description?.trim()));
  const lastAutoDescriptionRef = useRef('');

  useEffect(() => {
    return () => {
      if (enhancementTimeoutRef.current) {
        clearTimeout(enhancementTimeoutRef.current);
      }
    };
  }, []);

  const getStrictPreviewImageSrc = (src: string): string => {
    const safe = getSafeImageSrc(src, VEHICLE_SMALL_CARD_PLACEHOLDER_DATA_URI);
    if (!safe) return VEHICLE_SMALL_CARD_PLACEHOLDER_DATA_URI;
    if (safe === VEHICLE_SMALL_CARD_PLACEHOLDER_DATA_URI) return safe;
    if (safe.startsWith('blob:')) return safe;
    if (safe.startsWith('http://') || safe.startsWith('https://')) return safe;
    // Disallow arbitrary data URLs in editor previews; only our fixed placeholder is permitted.
    return VEHICLE_SMALL_CARD_PLACEHOLDER_DATA_URI;
  };

  useEffect(() => {
    if (vehicle) {
      descriptionManualRef.current = Boolean(vehicle.description?.trim());
      lastAutoDescriptionRef.current = '';
      setFormData({
        ...vehicle,
        qualityReport: vehicle.qualityReport || { fixesDone: [] },
      });
    }
  }, [vehicle]);

  const autoDescription = useMemo(
    () => buildVehicleDescription(formData),
    [
      formData.make,
      formData.model,
      formData.variant,
      formData.year,
      formData.registrationYear,
      formData.mileage,
      formData.noOfOwners,
      formData.city,
      formData.state,
      formData.rto,
      formData.price,
      formData.transmission,
      formData.fuelType,
      formData.fuelEfficiency,
      formData.color,
      formData.insuranceType,
      formData.insuranceValidity,
      formData.features,
    ]
  );

  useEffect(() => {
    if (!autoDescription || descriptionManualRef.current) return;
    lastAutoDescriptionRef.current = autoDescription;
    setFormData(prev =>
      prev.description === autoDescription ? prev : { ...prev, description: autoDescription }
    );
  }, [autoDescription]);

  const applyAutoDescription = useCallback(() => {
    if (!autoDescription) return;
    descriptionManualRef.current = false;
    lastAutoDescriptionRef.current = autoDescription;
    setFormData(prev => ({ ...prev, description: autoDescription }));
  }, [autoDescription]);

  // Convert storage paths to public URLs for display
  const displayImages = useMemo(() => {
    if (!formData.images || formData.images.length === 0) return [];

    try {
      const supabase = getSupabaseClient();
      return formData.images.map(image => {
        // If already a full URL, return as-is
        if (
          image &&
          (image.startsWith('http://') || image.startsWith('https://') || image.startsWith('data:'))
        ) {
          return image;
        }

        // If it's a storage path, convert to public URL
        if (image && typeof image === 'string' && image.trim() !== '') {
          let filePath = image.trim();

          // Ensure path has proper format
          if (!filePath.includes('/')) {
            filePath = `vehicles/${filePath}`;
          }

          const { data } = supabase.storage.from('Images').getPublicUrl(filePath);

          return data?.publicUrl || image;
        }

        return image;
      });
    } catch (error) {
      console.error('Error converting image URLs:', error);
      return formData.images; // Return original on error
    }
  }, [formData.images]);

  const validateField = (name: string, value: any): string => {
    switch (name) {
      case 'make':
      case 'model':
        return !value || value.trim() === ''
          ? `${name.charAt(0).toUpperCase() + name.slice(1)} is required`
          : '';
      case 'year':
        return !value || value < 1900 || value > new Date().getFullYear() + 1
          ? 'Please enter a valid year'
          : '';
      case 'price':
        return !value || value <= 0 ? 'Price must be greater than 0' : '';
      case 'mileage':
        return !value || value < 0 ? 'Mileage cannot be negative' : '';
      default:
        return '';
    }
  };

  const handleChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>
  ) => {
    const target = e.target;
    const { name } = target;
    const value = target.type === 'checkbox' ? (target as HTMLInputElement).checked : target.value;

    if (name === 'description') {
      const text = String(value);
      if (!text.trim()) descriptionManualRef.current = false;
      else if (text !== lastAutoDescriptionRef.current) descriptionManualRef.current = true;
    }

    // Clear error when user starts typing
    if (errors[name]) {
      setErrors(prev => ({ ...prev, [name]: '' }));
    }

    // For numeric fields, store as string during editing, parse only on blur or submit
    setFormData(prev => ({ ...prev, [name]: value }) as Vehicle);
  };

  const handleBlur = (
    e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>
  ) => {
    const { name, value } = e.target;
    const numericFields = ['year', 'price', 'mileage', 'registrationYear', 'noOfOwners'];

    // Parse numeric fields only when user finishes editing
    if (numericFields.includes(name)) {
      const parsedValue =
        value === '' ? 0 : name === 'price' ? parseFloat(value) : parseInt(value, 10);
      if (!isNaN(parsedValue)) {
        setFormData(prev => ({ ...prev, [name]: parsedValue }));
      }
    }
  };

  const handleAddFeature = () => {
    if (featureInput.trim() && !formData.features.includes(featureInput.trim())) {
      setFormData(prev => ({ ...prev, features: [...prev.features, featureInput.trim()] }));
      setFeatureInput('');
    }
  };

  const handleRemoveFeature = (featureToRemove: string) => {
    setFormData(prev => ({ ...prev, features: prev.features.filter(f => f !== featureToRemove) }));
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files) return;

    const files = Array.from(e.target.files);
    const input = e.target;

    try {
      // Use the same upload service as Dashboard for consistency
      const { uploadImages, validateImageFile } = await import('../services/imageUploadService');

      // Validate all files first
      for (const file of files) {
        const validation = validateImageFile(file);
        if (!validation.valid) {
          addToast(validation.error || 'Invalid image file', 'error');
          if (input) input.value = '';
          return;
        }
      }

      // Upload images using the service (resizes and stores in database)
      // Pass seller email from vehicle for ownership tracking
      const uploadResults = await uploadImages(files, 'vehicles', vehicle.sellerEmail);

      const failedUploads = uploadResults.filter(r => !r.success);
      if (failedUploads.length > 0) {
        const errorMessage = failedUploads
          .map(r => r.error)
          .filter(Boolean)
          .join(', ');
        addToast(
          `Failed to upload ${failedUploads.length} file(s)${errorMessage ? `: ${errorMessage}` : ''}`,
          'error'
        );
      }

      const successfulUrls = uploadResults.filter(r => r.success && r.url).map(r => r.url!);

      if (successfulUrls.length > 0) {
        const currentImages = formData.images || [];
        const remainingSlots = MAX_LISTING_IMAGES - currentImages.length;

        if (remainingSlots <= 0) {
          addToast(
            `Maximum ${MAX_LISTING_IMAGES} images allowed per vehicle. Please remove some images before adding more.`,
            'warning'
          );
          return;
        }

        const imagesToAdd = successfulUrls.slice(0, remainingSlots);
        if (successfulUrls.length > remainingSlots) {
          addToast(
            `Only ${remainingSlots} image(s) added. Maximum ${MAX_LISTING_IMAGES} images allowed per vehicle.`,
            'warning'
          );
        }

        setFormData(prev => ({ ...prev, images: [...(prev.images || []), ...imagesToAdd] }));
      }
    } catch (error) {
      console.error('Error uploading images:', error);
      addToast('Failed to upload images. Please try again.', 'error');
    } finally {
      if (input) input.value = '';
    }
  };

  const handleRemoveImageUrl = (urlToRemove: string) => {
    setFormData(prev => {
      const clearedChecklist = clearChecklistPhotoByUrl(
        prev.sellerDisclosureChecklist,
        urlToRemove
      );
      const checklistUrls = extractChecklistGalleryUrls(clearedChecklist);
      const extras = getExtraGalleryImages(
        clearedChecklist,
        (prev.images || []).filter(url => url !== urlToRemove)
      );
      return {
        ...prev,
        sellerDisclosureChecklist: clearedChecklist,
        images: mergeListingImages(checklistUrls, extras),
      };
    });
  };

  const aiReadyPhotoCount = countAiReadyPhotos(formData.sellerDisclosureChecklist);

  const validateForm = (): boolean => {
    const newErrors: Record<string, string> = {};

    // Validate required fields
    const requiredFields = ['make', 'model', 'year', 'price', 'mileage'];
    requiredFields.forEach(field => {
      const error = validateField(field, formData[field as keyof Vehicle]);
      if (error) newErrors[field] = error;
    });

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!validateForm()) {
      return;
    }

    setIsSubmitting(true);
    setIsEnhancing(true);

    try {
      // Run enhancement pipeline (validation + quality scoring)
      const result = await enhanceVehicleListing(formData, {
        runValidation: true,
        checkPhotoQuality: true,
        calculateListingScore: true,
      });

      setEnhancementResult(result);
      setIsEnhancing(false);

      if (!result.success) {
        // Show validation errors
        const newErrors: Record<string, string> = {};
        result.validation.errors.forEach(err => {
          newErrors[err.field] = err.message;
        });
        setErrors(newErrors);
        setIsSubmitting(false);
        return;
      }

      // Show enhancement summary briefly if there are enhancements
      if (result.enhancements.length > 0) {
        setShowEnhancementSummary(true);
        if (enhancementTimeoutRef.current) {
          clearTimeout(enhancementTimeoutRef.current);
        }
        enhancementTimeoutRef.current = setTimeout(async () => {
          enhancementTimeoutRef.current = null;
          setShowEnhancementSummary(false);
          await onSave(result.vehicle);
          setIsSubmitting(false);
        }, 2000);
      } else {
        await onSave(result.vehicle);
        setIsSubmitting(false);
      }
    } catch (error) {
      console.error('Enhancement/save error:', error);
      // Fallback to direct save if enhancement fails
      await onSave(formData);
      setIsSubmitting(false);
    }
  };

  // Get listing readiness info
  const listingReadiness = useMemo(() => isListingReadyToPublish(formData), [formData]);
  const improvementSuggestions = useMemo(() => {
    const validation = { isValid: true, errors: [], warnings: [] };
    return getListingImprovementSuggestions(formData, validation);
  }, [formData]);

  if (!vehicle) return null;

  const renderFormInput = (props: {
    label: string;
    name: keyof Vehicle | string;
    type?: string;
    value: any;
    required?: boolean;
    placeholder?: string;
  }) => (
    <EditFormInput
      {...props}
      onChange={handleChange}
      onBlur={handleBlur}
      error={errors[props.name as string]}
    />
  );

  type TabId = 'basic' | 'specs' | 'media';
  const TabButton = ({ tab, label, icon }: { tab: TabId; label: string; icon: string }) => (
    <button
      type="button"
      onClick={() => setActiveTab(tab)}
      className={`flex items-center gap-2 rounded-lg px-4 py-2 font-medium transition-all duration-200 ${
        activeTab === tab
          ? 'bg-reride-orange text-white shadow-md'
          : 'text-reride-text-dark hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-700'
      }`}
    >
      <span>{icon}</span>
      <span>{label}</span>
    </button>
  );

  return (
    <ModalBackdrop
      onClose={onClose}
      className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center p-4"
      backdropClassName="absolute inset-0 bg-black/60"
    >
      <div className="flex max-h-[95vh] w-full max-w-4xl flex-col rounded-xl bg-white shadow-2xl dark:bg-gray-900">
        <form onSubmit={handleSubmit} className="flex h-full flex-col">
          {/* Header */}
          <div className="flex items-center justify-between border-b border-gray-200 bg-gradient-to-r from-reride-orange to-reride-blue p-6 dark:border-gray-700">
            <div>
              <h2 className="text-2xl font-bold text-white">Edit Vehicle</h2>
              <p className="text-sm text-white/90">
                {vehicle.year} {vehicle.make} {vehicle.model}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="text-2xl text-white transition-colors hover:text-white/80"
            >
              ×
            </button>
          </div>

          {/* Tab Navigation */}
          <div className="flex items-center gap-2 border-b border-gray-200 bg-gray-50 p-4 dark:border-gray-700 dark:bg-gray-800">
            <TabButton tab="basic" label="Basic Info" icon="🚗" />
            <TabButton tab="specs" label="Specifications" icon="⚙️" />
            <TabButton tab="media" label="Media & Features" icon="📷" />
          </div>

          {/* Content Area */}
          <div className="flex-1 overflow-y-auto p-6">
            {activeTab === 'basic' && (
              <div className="space-y-6">
                <div className="rounded-lg bg-gray-50 p-6 dark:bg-gray-800">
                  <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold text-reride-text-dark dark:text-white">
                    <span>📋</span> Core Details
                  </h3>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {renderFormInput({
                      label: 'Make',
                      name: 'make',
                      value: formData.make,
                      required: true,
                      placeholder: 'e.g., Maruti Suzuki',
                    })}
                    {renderFormInput({
                      label: 'Model',
                      name: 'model',
                      value: formData.model,
                      required: true,
                      placeholder: 'e.g., Swift',
                    })}
                    {renderFormInput({
                      label: 'Year',
                      name: 'year',
                      type: 'number',
                      value: formData.year,
                      required: true,
                      placeholder: '2024',
                    })}
                    {renderFormInput({
                      label: 'Price (₹)',
                      name: 'price',
                      type: 'number',
                      value: formData.price,
                      required: true,
                      placeholder: '2340000',
                    })}
                    {renderFormInput({
                      label: 'Mileage (kms)',
                      name: 'mileage',
                      type: 'number',
                      value: formData.mileage,
                      required: true,
                      placeholder: '36916',
                    })}
                    {renderFormInput({
                      label: 'Color',
                      name: 'color',
                      value: formData.color,
                      placeholder: 'White',
                    })}
                    {renderFormInput({
                      label: 'Registration Year',
                      name: 'registrationYear',
                      type: 'number',
                      value: formData.registrationYear,
                      placeholder: '2024',
                    })}
                    {renderFormInput({
                      label: 'No. of Owners',
                      name: 'noOfOwners',
                      type: 'number',
                      value: formData.noOfOwners,
                      placeholder: '1',
                    })}
                    {renderFormInput({
                      label: 'RTO',
                      name: 'rto',
                      value: formData.rto,
                      placeholder: 'LA04',
                    })}
                  </div>
                </div>

                <div className="rounded-lg bg-gray-50 p-6 dark:bg-gray-800">
                  <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold text-reride-text-dark dark:text-white">
                    <span>🛡️</span> Insurance Details
                  </h3>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    {renderFormInput({
                      label: 'Insurance Validity',
                      name: 'insuranceValidity',
                      value: formData.insuranceValidity,
                      placeholder: 'Aug 2027',
                    })}
                    <div>
                      <label className="mb-1 block text-sm font-medium text-reride-text-dark dark:text-white">
                        Insurance Type
                      </label>
                      <select
                        name="insuranceType"
                        value={formData.insuranceType}
                        onChange={handleChange}
                        className="mt-1 block w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-reride-text-dark focus:border-transparent focus:outline-none focus:ring-2 focus:ring-reride-orange dark:border-gray-600 dark:bg-gray-800 dark:text-white"
                      >
                        <option value="">Select insurance type</option>
                        <option value="Third Party">Third Party</option>
                        <option value="Comprehensive">Comprehensive</option>
                        <option value="Expired">Expired</option>
                      </select>
                    </div>
                  </div>
                </div>

                {/* Vahan Verification Details */}
                <div className="rounded-lg border border-purple-200 bg-gradient-to-r from-purple-50 to-blue-50 p-6 dark:border-purple-700 dark:from-gray-800 dark:to-gray-800">
                  <h3 className="mb-2 flex items-center gap-2 text-lg font-semibold text-reride-text-dark dark:text-white">
                    <span>🔐</span> Vahan Verification Details
                  </h3>
                  <p className="mb-4 text-sm text-gray-600 dark:text-gray-400">
                    Provide these details for Vahan verification. This helps buyers verify your
                    vehicle's authenticity.
                  </p>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <div>
                      <label className="mb-1 block text-sm font-medium text-reride-text-dark dark:text-white">
                        Registration Number <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="text"
                        name="registrationNumber"
                        value={formData.registrationNumber || ''}
                        onChange={handleChange}
                        placeholder="e.g., MH12AB1234"
                        className="mt-1 block w-full rounded-lg border border-purple-200 bg-white px-3 py-2 uppercase text-reride-text-dark placeholder-gray-400 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-purple-500 dark:border-purple-600 dark:bg-gray-800 dark:text-white"
                        style={{ textTransform: 'uppercase' }}
                      />
                      <p className="mt-1 text-xs text-gray-500">
                        Full registration number as on RC
                      </p>
                    </div>
                    <div>
                      <label className="mb-1 block text-sm font-medium text-reride-text-dark dark:text-white">
                        Engine Number <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="text"
                        name="engineNumber"
                        value={formData.engineNumber || ''}
                        onChange={handleChange}
                        placeholder="e.g., K12MN1234567"
                        className="mt-1 block w-full rounded-lg border border-purple-200 bg-white px-3 py-2 uppercase text-reride-text-dark placeholder-gray-400 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-purple-500 dark:border-purple-600 dark:bg-gray-800 dark:text-white"
                        style={{ textTransform: 'uppercase' }}
                      />
                      <p className="mt-1 text-xs text-gray-500">Engine number from RC book</p>
                    </div>
                    <div>
                      <label className="mb-1 block text-sm font-medium text-reride-text-dark dark:text-white">
                        Chassis Number <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="text"
                        name="chassisNumber"
                        value={formData.chassisNumber || ''}
                        onChange={handleChange}
                        placeholder="e.g., MA3EJKD1S00A06535"
                        className="mt-1 block w-full rounded-lg border border-purple-200 bg-white px-3 py-2 uppercase text-reride-text-dark placeholder-gray-400 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-purple-500 dark:border-purple-600 dark:bg-gray-800 dark:text-white"
                        style={{ textTransform: 'uppercase' }}
                      />
                      <p className="mt-1 text-xs text-gray-500">Chassis number from RC book</p>
                    </div>
                  </div>
                  {formData.vahanVerifiedAt && (
                    <div className="mt-4 flex items-center gap-2 rounded-lg bg-green-50 px-3 py-2 text-green-600 dark:bg-green-900/20">
                      <svg
                        xmlns="http://www.w3.org/2000/svg"
                        className="h-5 w-5"
                        viewBox="0 0 20 20"
                        fill="currentColor"
                      >
                        <path
                          fillRule="evenodd"
                          d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z"
                          clipRule="evenodd"
                        />
                      </svg>
                      <span className="text-sm font-medium">
                        Verified with Vahan on{' '}
                        {new Date(formData.vahanVerifiedAt).toLocaleDateString('en-IN', {
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric',
                        })}
                      </span>
                    </div>
                  )}
                  {!formData.vahanVerifiedAt &&
                    formData.registrationNumber &&
                    formData.engineNumber &&
                    formData.chassisNumber && (
                      <div className="mt-4 flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-amber-600 dark:bg-amber-900/20">
                        <svg
                          xmlns="http://www.w3.org/2000/svg"
                          className="h-5 w-5"
                          viewBox="0 0 20 20"
                          fill="currentColor"
                        >
                          <path
                            fillRule="evenodd"
                            d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z"
                            clipRule="evenodd"
                          />
                        </svg>
                        <span className="text-sm font-medium">
                          Verification pending - Details will be verified with Vahan
                        </span>
                      </div>
                    )}
                </div>

                <div className="rounded-lg bg-gray-50 p-6 dark:bg-gray-800">
                  <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold text-reride-text-dark dark:text-white">
                    <span>📝</span> Description
                  </h3>
                  <div>
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <label className="block text-sm font-medium text-reride-text-dark dark:text-white">
                        Vehicle Description
                      </label>
                      <button
                        type="button"
                        disabled={!autoDescription}
                        onClick={applyAutoDescription}
                        className="text-xs font-semibold text-reride-orange disabled:opacity-40"
                      >
                        Refresh from details
                      </button>
                    </div>
                    <textarea
                      name="description"
                      value={formData.description}
                      onChange={handleChange}
                      rows={8}
                      maxLength={VEHICLE_DESCRIPTION_MAX_LENGTH}
                      placeholder="Fill details first to auto-generate a polished description…"
                      className="block w-full resize-none rounded-lg border border-gray-200 bg-white px-3 py-2 font-mono text-sm leading-relaxed text-reride-text-dark placeholder-gray-400 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-reride-orange dark:border-gray-600 dark:bg-gray-800 dark:text-white"
                    />
                    <p className="mt-1 text-right text-[10px] text-gray-400">
                      {(formData.description || '').length} / {VEHICLE_DESCRIPTION_MAX_LENGTH}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'specs' && (
              <div className="rounded-lg bg-gray-50 p-6 dark:bg-gray-800">
                <h3 className="mb-6 flex items-center gap-2 text-lg font-semibold text-reride-text-dark dark:text-white">
                  <span>⚙️</span> Technical Specifications
                </h3>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {renderFormInput({
                    label: 'Transmission',
                    name: 'transmission',
                    value: formData.transmission,
                    placeholder: 'DCT',
                  })}
                  {renderFormInput({
                    label: 'Fuel Type',
                    name: 'fuelType',
                    value: formData.fuelType,
                    placeholder: 'CNG',
                  })}
                  {renderFormInput({
                    label: 'Fuel Efficiency',
                    name: 'fuelEfficiency',
                    value: formData.fuelEfficiency,
                    placeholder: '25 KMPL',
                  })}
                </div>
              </div>
            )}

            {activeTab === 'media' && (
              <div className="space-y-6">
                <div className="rounded-lg bg-gray-50 p-6 dark:bg-gray-800">
                  <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold text-reride-text-dark dark:text-white">
                    <span>📷</span> Vehicle Images
                  </h3>

                  <p className="mb-4 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs text-gray-600 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-400">
                    Mandatory photos are managed in the disclosure checklist when creating/editing
                    via the seller dashboard.
                    {aiReadyPhotoCount > 0 && (
                      <span className="mt-1 block font-semibold text-emerald-700 dark:text-emerald-400">
                        {aiReadyPhotoCount}/6 checklist angles on file
                      </span>
                    )}
                  </p>

                  <div className="rounded-lg border-2 border-dashed border-gray-300 p-8 text-center transition-colors hover:border-reride-orange dark:border-gray-600">
                    <div className="flex flex-col items-center gap-4">
                      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-reride-orange/10">
                        <span className="text-2xl">📸</span>
                      </div>
                      <div>
                        <label htmlFor="file-upload" className="cursor-pointer">
                          <span className="text-lg font-medium text-reride-orange transition-colors hover:text-reride-blue">
                            Add extra images
                          </span>
                          <input
                            id="file-upload"
                            name="file-upload"
                            type="file"
                            className="sr-only"
                            multiple
                            accept="image/*"
                            onChange={handleImageUpload}
                          />
                        </label>
                        <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                          PNG, JPG, GIF up to 10MB each
                        </p>
                      </div>
                    </div>
                  </div>
                  {formData.images.length > 0 && (
                    <div className="mt-4">
                      <p className="mb-3 text-sm font-medium text-reride-text-dark dark:text-white">
                        Uploaded Images ({formData.images.length})
                      </p>
                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
                        {formData.images.map((url, index) => {
                          const displayUrl = displayImages[index] || url;
                          return (
                            <div key={index} className="group relative">
                              <img
                                src={getStrictPreviewImageSrc(displayUrl)}
                                className="h-20 w-full rounded-lg object-cover shadow-sm"
                                alt={`Vehicle image ${index + 1}`}
                                onError={e => {
                                  // Fallback to placeholder if image fails to load
                                  const target = e.target as HTMLImageElement;
                                  target.src = VEHICLE_SMALL_CARD_PLACEHOLDER_DATA_URI;
                                }}
                              />
                              <button
                                type="button"
                                onClick={() => handleRemoveImageUrl(url)}
                                className="absolute -right-2 -top-2 flex h-6 w-6 items-center justify-center rounded-full bg-red-500 text-xs text-white opacity-0 transition-opacity hover:bg-red-600 group-hover:opacity-100"
                              >
                                ×
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                <div className="rounded-lg bg-gray-50 p-6 dark:bg-gray-800">
                  <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold text-reride-text-dark dark:text-white">
                    <span>⭐</span> Key Features
                  </h3>
                  <div className="mb-4 flex gap-2">
                    <input
                      type="text"
                      value={featureInput}
                      onChange={e => setFeatureInput(e.target.value)}
                      onKeyDown={e => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddFeature();
                        }
                      }}
                      placeholder="e.g., Sunroof, Leather Seats, Navigation System"
                      className="flex-grow rounded-lg border border-gray-200 bg-white px-3 py-2 text-reride-text-dark placeholder-gray-400 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-reride-orange dark:border-gray-600 dark:bg-gray-800 dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={handleAddFeature}
                      className="rounded-lg bg-reride-orange px-4 py-2 font-medium text-white transition-colors hover:bg-reride-orange/90"
                    >
                      Add
                    </button>
                  </div>
                  {formData.features.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {formData.features.map(feature => (
                        <span
                          key={feature}
                          className="flex items-center gap-2 rounded-full border border-reride-orange/20 bg-reride-orange/10 px-3 py-1 text-sm font-medium text-reride-orange"
                        >
                          {feature}
                          <button
                            type="button"
                            onClick={() => handleRemoveFeature(feature)}
                            className="text-reride-orange transition-colors hover:text-red-500"
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Enhancement Summary Overlay */}
          {showEnhancementSummary && enhancementResult && (
            <div className="absolute inset-0 z-10 flex items-center justify-center rounded-xl bg-black/50">
              <div className="mx-4 max-w-md rounded-xl bg-white p-6 shadow-xl dark:bg-gray-800">
                <div className="mb-4 flex items-center gap-3">
                  <div className="flex h-12 w-12 items-center justify-center rounded-full bg-green-100 dark:bg-green-900">
                    <svg
                      className="h-6 w-6 text-green-600 dark:text-green-400"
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
                  </div>
                  <div>
                    <h3 className="font-semibold text-gray-900 dark:text-white">
                      Listing Enhanced
                    </h3>
                    <p className="text-sm text-gray-500 dark:text-gray-400">
                      Quality Score: {listingReadiness.qualityScore}/100
                    </p>
                  </div>
                </div>
                {enhancementResult.enhancements.length > 0 && (
                  <ul className="space-y-1 text-sm text-gray-600 dark:text-gray-300">
                    {enhancementResult.enhancements.slice(0, 4).map((e, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className="mt-0.5 text-green-500">✓</span>
                        <span>{e}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="mt-4 flex items-center gap-2 text-sm text-gray-500">
                  <div className="h-4 w-4 animate-spin rounded-full border-2 border-reride-orange border-t-transparent"></div>
                  Saving...
                </div>
              </div>
            </div>
          )}

          {/* Sticky Footer */}
          <div className="sticky bottom-0 border-t border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-900">
            {/* Quality Score & Suggestions Row */}
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-4">
                {/* Quality Score */}
                <div className="flex items-center gap-2">
                  <span className="text-xs text-gray-500 dark:text-gray-400">Listing Quality:</span>
                  <div className="flex items-center gap-1">
                    <div className="h-2 w-20 overflow-hidden rounded-full bg-gray-200 dark:bg-gray-700">
                      <div
                        className={`h-full rounded-full transition-all ${
                          listingReadiness.qualityScore >= 70
                            ? 'bg-green-500'
                            : listingReadiness.qualityScore >= 40
                              ? 'bg-yellow-500'
                              : 'bg-red-500'
                        }`}
                        style={{ width: `${listingReadiness.qualityScore}%` }}
                      />
                    </div>
                    <span
                      className={`text-xs font-medium ${
                        listingReadiness.qualityScore >= 70
                          ? 'text-green-600'
                          : listingReadiness.qualityScore >= 40
                            ? 'text-yellow-600'
                            : 'text-red-600'
                      }`}
                    >
                      {listingReadiness.qualityScore}/100
                    </span>
                  </div>
                </div>
                {/* Missing Fields */}
                {!listingReadiness.ready && (
                  <span className="text-xs text-red-500">
                    Missing: {listingReadiness.missingFields.join(', ')}
                  </span>
                )}
              </div>
            </div>

            {/* Improvement Suggestions */}
            {improvementSuggestions.length > 0 && (
              <div className="mb-3 rounded-lg bg-amber-50 p-2 dark:bg-amber-900/20">
                <p className="flex items-center gap-1 text-xs text-amber-700 dark:text-amber-400">
                  <svg className="h-4 w-4" fill="currentColor" viewBox="0 0 20 20">
                    <path
                      fillRule="evenodd"
                      d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z"
                      clipRule="evenodd"
                    />
                  </svg>
                  Tip: {improvementSuggestions[0]}
                </p>
              </div>
            )}

            {/* Action Buttons Row */}
            <div className="flex items-center justify-between">
              <div className="text-sm text-gray-500 dark:text-gray-400">
                {Object.keys(errors).length > 0 && (
                  <span className="text-red-500">
                    Please fix {Object.keys(errors).length} error(s) before saving
                  </span>
                )}
              </div>
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border border-gray-300 px-6 py-2 font-medium text-reride-text-dark transition-colors hover:bg-gray-50 dark:border-gray-600 dark:text-white dark:hover:bg-gray-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={
                    isSubmitting || Object.keys(errors).length > 0 || !listingReadiness.ready
                  }
                  className="flex items-center gap-2 rounded-lg bg-reride-orange px-6 py-2 font-medium text-white transition-colors hover:bg-reride-orange/90 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isSubmitting ? (
                    <>
                      <div className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent"></div>
                      {isEnhancing ? 'Analyzing...' : 'Saving...'}
                    </>
                  ) : (
                    <>
                      Save Changes
                      {formData.images && formData.images.length >= 4 && (
                        <span className="text-xs opacity-75">+ AI</span>
                      )}
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </form>
      </div>
    </ModalBackdrop>
  );
};

export default EditVehicleModal;
