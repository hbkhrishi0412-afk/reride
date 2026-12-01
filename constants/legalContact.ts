/**
 * Legal / contact strings for Privacy Policy, Grievance Officer, etc.
 * Override via Vite env in production (see .env.example).
 */

const env =
  typeof import.meta !== 'undefined' && import.meta.env
    ? import.meta.env
    : ({} as Record<string, string | undefined>);

export const legalEntityName = (env.VITE_LEGAL_ENTITY_NAME || 'ReRide').trim();

export const registeredAddressIndia = (env.VITE_REGISTERED_ADDRESS_INDIA || '').trim();

export const grievanceEmail = (env.VITE_GRIEVANCE_EMAIL || 'grievance@reride.co.in').trim();

export const privacyEmail = (env.VITE_PRIVACY_EMAIL || 'privacy@reride.co.in').trim();

export const supportEmail = (env.VITE_SUPPORT_EMAIL || 'support@reride.co.in').trim();

/** Public UPI payee shown on the manual "Bank / UPI proof" tab. Empty = section hidden. */
export const paymentUpiId = (env.VITE_PAYMENT_UPI_ID || '').trim();
export const paymentUpiQrUrl = (env.VITE_PAYMENT_UPI_QR_URL || '').trim();
