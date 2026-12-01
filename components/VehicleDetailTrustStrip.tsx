import React from 'react';
import { useTranslation } from 'react-i18next';

/** Desktop listing detail — same cues as mobile trust strip. */
export const VehicleDetailTrustStrip: React.FC = () => {
  const { t } = useTranslation();
  const items = [
    t('trust.strip.inspect', { defaultValue: 'Inspect in person before you pay' }),
    t('trust.strip.docs', {
      defaultValue: 'Verify RC, insurance & service records with the seller',
    }),
    t('trust.strip.chat', { defaultValue: 'Chat in-app; avoid sharing OTPs or passwords' }),
    t('trust.strip.meet', { defaultValue: 'Meet in a safe, public place for handover' }),
  ];

  return (
    <section
      className="rounded-xl border border-emerald-100 bg-emerald-50/80 px-4 py-3"
      aria-label={t('trust.strip.aria', { defaultValue: 'Buying safely' })}
    >
      <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-emerald-800">
        {t('trust.strip.title', { defaultValue: 'Buy with confidence' })}
      </h3>
      <ul className="grid gap-1.5 text-xs text-emerald-900 sm:grid-cols-2">
        {items.map(text => (
          <li key={text} className="flex gap-2">
            <span className="shrink-0 text-emerald-600" aria-hidden>
              ✓
            </span>
            <span>{text}</span>
          </li>
        ))}
      </ul>
    </section>
  );
};

export default VehicleDetailTrustStrip;
