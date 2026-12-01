import React, { useState, useRef, useEffect } from 'react';
import {
  getOptimizedImageUrl,
  getSafeImageSrc,
  VEHICLE_IMAGE_PLACEHOLDER_DATA_URI,
  isInlineImagePlaceholder,
  isPlaceholderService,
  isSupabaseRenderTransformPublicUrl,
  markSupabaseTransformsDisabled,
} from '../utils/imageUtils';
import { logError, logInfo, logWarn } from '../utils/logger';

interface LazyImageProps {
  src: string;
  alt: string;
  className?: string;
  width?: number;
  quality?: number;
  placeholder?: string;
  onLoad?: () => void;
  onError?: () => void;
  eager?: boolean; // For critical above-the-fold images (LCP)
  fetchPriority?: 'high' | 'low' | 'auto'; // For LCP optimization
}

/**
 * Lazy-loaded Image Component with Intersection Observer
 * Optimized for mobile app performance
 */
export const LazyImage: React.FC<LazyImageProps> = React.memo(
  ({
    src,
    alt,
    className = '',
    width,
    quality = 80,
    placeholder,
    onLoad,
    onError,
    eager = false,
    fetchPriority = 'auto',
  }) => {
    const [isLoaded, setIsLoaded] = useState(false);
    const [isInView, setIsInView] = useState(eager); // Load immediately if eager
    const [hasError, setHasError] = useState(false);
    const containerRef = useRef<HTMLDivElement>(null);
    const imgRef = useRef<HTMLImageElement>(null);
    const observerRef = useRef<IntersectionObserver | null>(null);

    useEffect(() => {
      // Skip lazy loading for eager images (critical LCP images)
      if (eager) {
        setIsInView(true);
        return;
      }

      // Use Intersection Observer for lazy loading
      if (!containerRef.current || typeof window === 'undefined') {
        // Fallback: load immediately if IntersectionObserver is not available
        if (typeof window === 'undefined' || !window.IntersectionObserver) {
          setIsInView(true);
        }
        return;
      }

      // For mobile app, load images more aggressively (smaller threshold)
      const options = {
        root: null,
        rootMargin: '50px', // Start loading 50px before image enters viewport
        threshold: 0.01,
      };

      try {
        observerRef.current = new IntersectionObserver(entries => {
          entries.forEach(entry => {
            if (entry.isIntersecting) {
              setIsInView(true);
              observerRef.current?.disconnect();
            }
          });
        }, options);

        if (containerRef.current) {
          observerRef.current.observe(containerRef.current);
        }
      } catch (error) {
        // Fallback if IntersectionObserver fails
        logWarn('IntersectionObserver not supported, loading image immediately');
        setIsInView(true);
      }

      return () => {
        if (observerRef.current) {
          observerRef.current.disconnect();
        }
      };
    }, [eager]);

    // New vehicle / URL: clear error and load state (otherwise a prior failed LazyImage stays broken).
    useEffect(() => {
      setHasError(false);
      setIsLoaded(false);
    }, [src]);

    // Ensure src is valid before optimizing
    const validSrc =
      src && src.trim() !== '' ? src : placeholder || VEHICLE_IMAGE_PLACEHOLDER_DATA_URI;
    const optimizedSrc = isInView ? getOptimizedImageUrl(validSrc, width, quality) : '';
    const displaySrc = hasError ? placeholder || VEHICLE_IMAGE_PLACEHOLDER_DATA_URI : optimizedSrc;

    const handleLoad = () => {
      setIsLoaded(true);
      if (onLoad) onLoad();
    };

    const handleError = (e?: React.SyntheticEvent<HTMLImageElement, Event>) => {
      // Prevent infinite error loops
      const target = e?.target as HTMLImageElement;
      const textCarParam = (() => {
        if (!target?.src) return false;
        try {
          return new URL(target.src, 'https://invalid.invalid/').searchParams.get('text') === 'Car';
        } catch {
          return false;
        }
      })();
      if (
        target &&
        !isInlineImagePlaceholder(target.src) &&
        !isPlaceholderService(target.src) &&
        !textCarParam
      ) {
        // Supabase transform URL failed (e.g. project without the render endpoint
        // enabled, or a transient 4xx). Retry once with the raw `/object/public/`
        // URL before giving up — this fixes cards that would otherwise render
        // empty gray when the optimized variant 404s.
        const failedUrl = target.src;
        if (isSupabaseRenderTransformPublicUrl(failedUrl)) {
          // Transforms are not available for this project — disable them app-wide so
          // no other image requests the broken render endpoint again this session.
          markSupabaseTransformsDisabled();
          const rawUrl = failedUrl
            .replace('/storage/v1/render/image/public/', '/storage/v1/object/public/')
            .split('?')[0];
          if (rawUrl && rawUrl !== failedUrl) {
            logInfo('LazyImage: transform failed, falling back to raw object URL', {
              from: failedUrl,
              to: rawUrl,
            });
            target.src = rawUrl;
            return;
          }
        }

        // Try to convert Supabase storage path if it looks like one
        if (
          src &&
          !src.startsWith('http') &&
          !src.startsWith('data:') &&
          !src.startsWith('blob:')
        ) {
          // This might be a Supabase storage path that wasn't converted
          try {
            if (typeof window !== 'undefined') {
              import('../lib/supabase.js')
                .then(({ getSupabaseClient }) => {
                  const supabase = getSupabaseClient();

                  // Try different path formats
                  const pathAttempts = [
                    src, // Original path
                    src.includes('/') ? src : `vehicles/${src}`, // Add vehicles prefix if missing
                  ];

                  for (const path of pathAttempts) {
                    const { data } = supabase.storage.from('Images').getPublicUrl(path);

                    if (data?.publicUrl && data.publicUrl !== src) {
                      logInfo('✅ LazyImage: Converted storage path to URL:', {
                        original: src,
                        path,
                        url: data.publicUrl,
                      });
                      target.src = data.publicUrl;
                      return; // Don't set error if we can convert it
                    }
                  }

                  // If all attempts failed, log for debugging
                  logWarn('⚠️ LazyImage: Could not convert storage path:', {
                    original: src,
                    attemptedPaths: pathAttempts,
                    error: 'No valid public URL generated',
                  });
                  setHasError(true);
                })
                .catch(err => {
                  logError('❌ LazyImage: Error importing Supabase client:', err);
                  setHasError(true);
                });
              return; // Don't set error immediately, wait for async conversion
            }
          } catch (err) {
            logError('❌ LazyImage: Error in handleError:', err);
            // Fall through to set error
          }
        } else {
          // Log failed image load for debugging
          logWarn('⚠️ LazyImage: Image failed to load:', {
            src: target.src,
            originalSrc: src,
            isPlaceholder:
              isInlineImagePlaceholder(target.src) ||
              isPlaceholderService(target.src) ||
              textCarParam,
          });
        }
      }
      setHasError(true);
      if (onError) onError();
    };

    // Use a default placeholder if src is empty or invalid
    const defaultPlaceholder = VEHICLE_IMAGE_PLACEHOLDER_DATA_URI;
    const rawFinalSrc = displaySrc || (src && src.trim() !== '' ? src : defaultPlaceholder);
    const finalSrc = getSafeImageSrc(rawFinalSrc, defaultPlaceholder);

    return (
      <div ref={containerRef} className={`relative overflow-hidden ${className}`}>
        {/* Placeholder/Skeleton */}
        {!isLoaded && !hasError && isInView && (
          <div className="absolute inset-0 z-0 animate-pulse bg-gray-200" />
        )}

        {/* Error placeholder */}
        {hasError && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-gray-300">
            <div className="text-center text-sm text-gray-500">
              <svg
                className="mx-auto mb-2 h-12 w-12"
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
              <p>Image not available</p>
            </div>
          </div>
        )}

        {/* Actual Image — finalSrc is validated for URL/data/blob before use (CodeQL: DOM xss) */}
        {isInView && !hasError && finalSrc && (
          <img
            ref={imgRef}
            src={finalSrc}
            alt={alt}
            className={`h-full w-full transition-opacity duration-300 ${
              isLoaded ? 'opacity-100' : 'opacity-0'
            }`}
            style={{ objectFit: 'cover' }}
            loading={eager ? 'eager' : 'lazy'}
            fetchPriority={fetchPriority}
            onLoad={handleLoad}
            onError={handleError}
            decoding="async"
          />
        )}

        {/* Fallback for browsers without Intersection Observer or immediate load */}
        {(typeof window === 'undefined' || !window.IntersectionObserver) &&
          !hasError &&
          finalSrc && (
            <img
              src={finalSrc}
              alt={alt}
              className={`h-full w-full`}
              style={{ objectFit: 'cover' }}
              loading={eager ? 'eager' : 'lazy'}
              fetchPriority={fetchPriority}
              onLoad={handleLoad}
              onError={handleError}
            />
          )}
      </div>
    );
  }
);

LazyImage.displayName = 'LazyImage';

export default LazyImage;
