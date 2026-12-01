import React from 'react';
import { MobileFilterSheet } from './MobileFilterSheet';
import { useShare } from '../hooks/useMobileFeatures';
import type { Vehicle } from '../types';

interface MobileShareSheetProps {
  url: string;
  title: string;
  onClose: () => void;
  vehicle?: Vehicle; // Optional vehicle for enhanced sharing
}

/**
 * Mobile Share Sheet Component
 * Native-like share sheet for mobile devices
 */
export const MobileShareSheet: React.FC<MobileShareSheetProps> = ({
  url,
  title,
  onClose,
  vehicle,
}) => {
  const { share, shareVehicleListing, isSharing } = useShare();

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(url);
      // Show toast or feedback
      onClose();
    } catch (error) {
      console.error('Failed to copy link:', error);
    }
  };

  const handleShare = async () => {
    // Use enhanced shareVehicleListing if vehicle is provided
    if (vehicle) {
      const success = await shareVehicleListing({
        id: vehicle.id,
        make: vehicle.make,
        model: vehicle.model,
        year: vehicle.year,
        price: vehicle.price,
        images: vehicle.images,
      });
      if (success) {
        onClose();
      }
    } else {
      // Fallback to basic share
      const success = await share({
        title,
        text: `Check out this vehicle: ${title}`,
        url,
      });
      if (success) {
        onClose();
      } else {
        // Fallback to copy link if share fails
        handleCopyLink();
      }
    }
  };

  const shareOptions = [
    {
      id: 'native',
      label: 'Share',
      icon: (
        <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z"
          />
        </svg>
      ),
      onClick: handleShare,
    },
    {
      id: 'copy',
      label: 'Copy Link',
      icon: (
        <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"
          />
        </svg>
      ),
      onClick: handleCopyLink,
    },
    {
      id: 'facebook',
      label: 'Facebook',
      icon: (
        <svg className="h-6 w-6" fill="currentColor" viewBox="0 0 24 24">
          <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
        </svg>
      ),
      onClick: () => {
        window.open(
          `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`,
          '_blank'
        );
        onClose();
      },
    },
    {
      id: 'twitter',
      label: 'Twitter',
      icon: (
        <svg className="h-6 w-6" fill="currentColor" viewBox="0 0 24 24">
          <path d="M23.953 4.57a10 10 0 01-2.825.775 4.958 4.958 0 002.163-2.723c-.951.555-2.005.959-3.127 1.184a4.92 4.92 0 00-8.384 4.482C7.69 8.095 4.067 6.13 1.64 3.162a4.822 4.822 0 00-.666 2.475c0 1.71.87 3.213 2.188 4.096a4.904 4.904 0 01-2.228-.616v.06a4.923 4.923 0 003.946 4.827 4.996 4.996 0 01-2.212.085 4.936 4.936 0 004.604 3.417 9.867 9.867 0 01-6.102 2.105c-.39 0-.779-.023-1.17-.067a13.995 13.995 0 007.557 2.209c9.053 0 13.998-7.496 13.998-13.985 0-.21 0-.42-.015-.63A9.935 9.935 0 0024 4.59z" />
        </svg>
      ),
      onClick: () => {
        window.open(
          `https://twitter.com/intent/tweet?url=${encodeURIComponent(url)}&text=${encodeURIComponent(title)}`,
          '_blank'
        );
        onClose();
      },
    },
  ];

  return (
    <MobileFilterSheet isOpen={true} onClose={onClose} title="Share">
      <div className="py-4">
        <div className="grid grid-cols-4 gap-4">
          {shareOptions.map(option => (
            <button
              key={option.id}
              onClick={option.onClick}
              className="flex flex-col items-center gap-2 rounded-xl p-4 transition-colors active:bg-gray-100"
            >
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-gray-100 text-gray-700">
                {option.icon}
              </div>
              <span className="text-xs font-medium text-gray-700">{option.label}</span>
            </button>
          ))}
        </div>
      </div>
    </MobileFilterSheet>
  );
};

export default MobileShareSheet;
