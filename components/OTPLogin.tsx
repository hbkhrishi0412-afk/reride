import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import {
  sendOTP,
  verifyOTP,
  syncWithBackend,
  initializeRecaptcha,
  cleanupRecaptcha,
} from '../services/authService';
import { User } from '../types';
import useIsMobileApp from '../hooks/useIsMobileApp';

interface OTPLoginProps {
  onLogin: (user: User) => void;
  role: 'customer' | 'seller';
  onCancel: () => void;
}

const OTPLogin: React.FC<OTPLoginProps> = ({ onLogin, role, onCancel }) => {
  const { t } = useTranslation();
  const { isMobileApp } = useIsMobileApp();
  const viaWhatsApp = import.meta.env.VITE_OTP_SMS_PROVIDER === 'whatsapp';
  const subtitleKey = viaWhatsApp ? 'auth.otp.subtitleWhatsapp' : 'auth.otp.subtitle';
  const sentKey = viaWhatsApp ? 'auth.otp.sentToWhatsapp' : 'auth.otp.sentTo';
  const [phoneNumber, setPhoneNumber] = useState('');
  const [otp, setOtp] = useState('');
  const [confirmationResult, setConfirmationResult] = useState<any | null>(null);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [otpSent, setOtpSent] = useState(false);

  useEffect(() => {
    // Initialize reCAPTCHA when component mounts
    initializeRecaptcha();

    return () => {
      // Cleanup on unmount
      cleanupRecaptcha();
    };
  }, []);

  const handleSendOTP = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setIsLoading(true);

    try {
      if (!phoneNumber) {
        throw new Error(t('auth.otp.error.phoneRequired'));
      }

      // Validate Indian phone number format
      const phoneRegex = /^[6-9]\d{9}$/;
      if (!phoneRegex.test(phoneNumber.replace(/^(\+91)?/, ''))) {
        throw new Error(t('auth.otp.error.invalidPhone'));
      }

      const result = await sendOTP(phoneNumber);

      if (result.success && result.confirmationResult) {
        setConfirmationResult(result.confirmationResult);
        setOtpSent(true);
      } else {
        throw new Error(result.reason || t('auth.otp.error.sendFailed'));
      }
    } catch (err) {
      console.error('OTP send failed:', err);
      setError(err instanceof Error && err.message ? err.message : t('auth.otp.error.sendFailed'));
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyOTP = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setIsLoading(true);

    try {
      if (!confirmationResult) {
        throw new Error(t('auth.otp.error.requestOtpFirst'));
      }

      if (!otp || otp.length !== 6) {
        throw new Error(t('auth.otp.error.invalidOtpLength'));
      }

      const result = await verifyOTP(confirmationResult, otp, role);

      if (result.success && result.sessionComplete && result.appUser) {
        onLogin(result.appUser);
        return;
      }

      if (result.success && result.firebaseUser) {
        const backendResult = await syncWithBackend(result.firebaseUser, role, 'phone');

        if (backendResult.success && backendResult.user) {
          onLogin(backendResult.user);
        } else {
          throw new Error(backendResult.reason || t('auth.otp.error.backendAuth'));
        }
      } else {
        throw new Error(result.reason || t('auth.otp.error.invalidOtp'));
      }
    } catch (err) {
      console.error('OTP verify failed:', err);
      setError(
        err instanceof Error && err.message ? err.message : t('auth.otp.error.verifyFailed')
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleResendOTP = async () => {
    setOtp('');
    setOtpSent(false);
    setConfirmationResult(null);
    await handleSendOTP(new Event('submit') as any);
  };

  // Mobile App UI
  if (isMobileApp) {
    return (
      <div className="space-y-6">
        <div className="text-center">
          <h3
            className="mb-2 text-2xl font-bold tracking-tight text-white"
            style={{ letterSpacing: '-0.02em' }}
          >
            {t('auth.otp.title')}
          </h3>
          <p className="text-sm font-medium text-white/90">{t(subtitleKey)}</p>
        </div>

        {!otpSent ? (
          <form onSubmit={handleSendOTP} className="space-y-5">
            <div>
              <label htmlFor="phone-number" className="sr-only">
                {t('auth.otp.phoneLabel', { defaultValue: 'Phone number' })}
              </label>
              <div className="flex">
                <span className="inline-flex items-center rounded-l-2xl border border-white/30 bg-white/20 px-4 py-4 text-base font-semibold text-white backdrop-blur-sm">
                  +91
                </span>
                <input
                  id="phone-number"
                  type="tel"
                  maxLength={10}
                  placeholder={t('auth.otp.placeholder10')}
                  value={phoneNumber}
                  onChange={e => setPhoneNumber(e.target.value.replace(/\D/g, ''))}
                  className="border-0.5 flex-1 rounded-r-2xl border-white/30 bg-white/95 px-5 py-4 text-base text-gray-900 placeholder-gray-500 backdrop-blur-sm transition-all focus:bg-white focus:outline-none focus:ring-2 focus:ring-white/50"
                  required
                />
              </div>
            </div>

            {error && (
              <div className="rounded-xl border border-red-200 bg-red-50 p-4">
                <p className="text-center text-sm font-medium text-red-600">{error}</p>
              </div>
            )}

            <div className="flex gap-3">
              <button
                type="button"
                onClick={onCancel}
                className="flex-1 rounded-2xl border border-white/30 bg-white/20 px-4 py-4 font-semibold text-white backdrop-blur-sm transition-all active:scale-95"
              >
                {t('auth.otp.cancel')}
              </button>
              <button
                type="submit"
                disabled={isLoading}
                className="flex-1 rounded-2xl px-4 py-4 text-base font-bold text-white transition-all disabled:cursor-not-allowed disabled:opacity-50"
                style={{
                  background: 'linear-gradient(135deg, #FF6B35 0%, #FF8456 100%)',
                  boxShadow: '0 4px 12px rgba(255, 107, 53, 0.3)',
                }}
                onMouseDown={e => {
                  if (!isLoading) e.currentTarget.style.transform = 'scale(0.97)';
                }}
                onMouseUp={e => {
                  if (!isLoading) e.currentTarget.style.transform = 'scale(1)';
                }}
              >
                {isLoading ? t('auth.otp.sending') : t('auth.otp.send')}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleVerifyOTP} className="space-y-5">
            <div>
              <input
                id="otp"
                type="text"
                maxLength={6}
                placeholder={t('auth.otp.placeholder6')}
                value={otp}
                onChange={e => setOtp(e.target.value.replace(/\D/g, ''))}
                className="border-0.5 w-full rounded-2xl border-white/30 bg-white/95 px-5 py-4 text-center text-3xl font-bold tracking-[0.5em] text-gray-900 placeholder-gray-400 backdrop-blur-sm transition-all focus:bg-white focus:outline-none focus:ring-2 focus:ring-white/50"
                required
              />
              <p className="mt-3 text-center text-xs font-medium text-white/80">
                {t(sentKey, { phone: phoneNumber })}
              </p>
            </div>

            {error && (
              <div className="rounded-xl border border-red-200 bg-red-50 p-4">
                <p className="text-center text-sm font-medium text-red-600">{error}</p>
              </div>
            )}

            <div className="flex gap-3">
              <button
                type="button"
                onClick={handleResendOTP}
                disabled={isLoading}
                className="flex-1 rounded-2xl border border-white/30 bg-white/20 px-4 py-4 font-semibold text-white backdrop-blur-sm transition-all active:scale-95 disabled:opacity-50"
              >
                {t('auth.otp.resend')}
              </button>
              <button
                type="submit"
                disabled={isLoading}
                className="flex-1 rounded-2xl px-4 py-4 text-base font-bold text-white transition-all disabled:cursor-not-allowed disabled:opacity-50"
                style={{
                  background: 'linear-gradient(135deg, #FF6B35 0%, #FF8456 100%)',
                  boxShadow: '0 4px 12px rgba(255, 107, 53, 0.3)',
                }}
                onMouseDown={e => {
                  if (!isLoading) e.currentTarget.style.transform = 'scale(0.97)';
                }}
                onMouseUp={e => {
                  if (!isLoading) e.currentTarget.style.transform = 'scale(1)';
                }}
              >
                {isLoading ? t('auth.otp.verifying') : t('auth.otp.verify')}
              </button>
            </div>
          </form>
        )}

        {/* Invisible reCAPTCHA container */}
        <div id="recaptcha-container"></div>
      </div>
    );
  }

  // Desktop UI
  return (
    <div className="space-y-6">
      <div className="text-center">
        <h3 className="mb-2 text-2xl font-bold text-reride-text-dark">{t('auth.otp.title')}</h3>
        <p className="text-sm text-gray-600">{t(subtitleKey)}</p>
      </div>

      {!otpSent ? (
        <form onSubmit={handleSendOTP} className="space-y-4">
          <div>
            <label htmlFor="phone-number" className="mb-2 block text-sm font-medium text-gray-700">
              {t('auth.otp.mobileNumber')}
            </label>
            <div className="flex">
              <span className="inline-flex items-center rounded-l-md border border-r-0 border-gray-300 bg-gray-50 px-3 text-sm text-gray-500">
                +91
              </span>
              <input
                id="phone-number"
                type="tel"
                maxLength={10}
                placeholder={t('auth.otp.placeholder10Desktop')}
                value={phoneNumber}
                onChange={e => setPhoneNumber(e.target.value.replace(/\D/g, ''))}
                className="flex-1 rounded-r-md border border-gray-300 px-4 py-3 focus:border-reride-orange focus:outline-none focus:ring-2 focus:ring-reride-orange"
                required
              />
            </div>
          </div>

          {error && <p className="text-sm text-red-600">{error}</p>}

          <div className="flex gap-3">
            <button
              type="button"
              onClick={onCancel}
              className="flex-1 rounded-md border border-gray-300 px-4 py-3 text-gray-700 transition-colors hover:bg-gray-50"
            >
              {t('auth.otp.cancel')}
            </button>
            <button
              type="submit"
              disabled={isLoading}
              className="flex-1 rounded-md bg-reride-orange px-4 py-3 text-white transition-colors hover:bg-reride-orange-dark focus:outline-none focus:ring-2 focus:ring-reride-orange focus:ring-offset-2 disabled:opacity-50"
            >
              {isLoading ? t('auth.otp.sending') : t('auth.otp.send')}
            </button>
          </div>
        </form>
      ) : (
        <form onSubmit={handleVerifyOTP} className="space-y-4">
          <div>
            <label htmlFor="otp" className="mb-2 block text-sm font-medium text-gray-700">
              {t('auth.otp.enterOtpLabel')}
            </label>
            <input
              id="otp"
              type="text"
              maxLength={6}
              placeholder={t('auth.otp.placeholder6')}
              value={otp}
              onChange={e => setOtp(e.target.value.replace(/\D/g, ''))}
              className="w-full rounded-md border border-gray-300 px-4 py-3 text-center text-2xl tracking-widest focus:border-reride-orange focus:outline-none focus:ring-2 focus:ring-reride-orange"
              required
            />
            <p className="mt-2 text-xs text-gray-600">{t(sentKey, { phone: phoneNumber })}</p>
          </div>

          {error && <p className="text-sm text-red-600">{error}</p>}

          <div className="flex gap-3">
            <button
              type="button"
              onClick={handleResendOTP}
              disabled={isLoading}
              className="flex-1 rounded-md border border-gray-300 px-4 py-3 text-gray-700 transition-colors hover:bg-gray-50 disabled:opacity-50"
            >
              {t('auth.otp.resend')}
            </button>
            <button
              type="submit"
              disabled={isLoading}
              className="flex-1 rounded-md bg-reride-orange px-4 py-3 text-white transition-colors hover:bg-reride-orange-dark focus:outline-none focus:ring-2 focus:ring-reride-orange focus:ring-offset-2 disabled:opacity-50"
            >
              {isLoading ? t('auth.otp.verifying') : t('auth.otp.verify')}
            </button>
          </div>
        </form>
      )}

      {/* Invisible reCAPTCHA container */}
      <div id="recaptcha-container"></div>
    </div>
  );
};

export default OTPLogin;
