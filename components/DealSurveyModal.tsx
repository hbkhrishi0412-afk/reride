import React, { useState } from 'react';
import { submitDealSurvey } from '../services/dealService.js';
import { DEAL_ASSISTANCE_PACKAGES } from '../types.js';
import { useApp } from './AppProvider';
import { ModalShell } from './primitives/ModalShell';

interface DealSurveyModalProps {
  surveyId: string;
  leadId: string;
  vehicleName?: string;
  onClose: () => void;
  onSubmitted: () => void;
}

export const DealSurveyModal: React.FC<DealSurveyModalProps> = ({
  surveyId,
  leadId,
  vehicleName,
  onClose,
  onSubmitted,
}) => {
  const { addToast } = useApp();
  const [step, setStep] = useState<'purchase' | 'services'>('purchase');
  const [loading, setLoading] = useState(false);
  const [selectedServices, setSelectedServices] = useState<string[]>([]);

  const handlePurchaseResponse = async (response: 'yes' | 'no' | 'negotiating') => {
    if (response === 'yes') {
      setStep('services');
      return;
    }
    setLoading(true);
    try {
      await submitDealSurvey(surveyId, response);
      onSubmitted();
      onClose();
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to submit', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleServicesSubmit = async () => {
    setLoading(true);
    try {
      await submitDealSurvey(surveyId, 'yes', selectedServices);
      onSubmitted();
      onClose();
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to submit', 'error');
    } finally {
      setLoading(false);
    }
  };

  const toggleService = (id: string) => {
    setSelectedServices(prev => (prev.includes(id) ? prev.filter(s => s !== id) : [...prev, id]));
  };

  return (
    <ModalShell isOpen onClose={onClose} aria-label="Close deal survey dialog">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl dark:bg-brand-gray-800">
        {step === 'purchase' ? (
          <>
            <h2 className="mb-2 text-lg font-bold text-reride-text-dark dark:text-white">
              Quick Check-in
            </h2>
            <p className="mb-4 text-sm text-slate-600 dark:text-slate-300">
              {vehicleName
                ? `Did you purchase the ${vehicleName}?`
                : 'Did you purchase this vehicle?'}
            </p>
            <div className="space-y-2">
              <button
                onClick={() => handlePurchaseResponse('yes')}
                disabled={loading}
                className="w-full rounded-lg bg-green-600 py-2.5 font-semibold text-white hover:bg-green-700"
              >
                Yes
              </button>
              <button
                onClick={() => handlePurchaseResponse('no')}
                disabled={loading}
                className="w-full rounded-lg bg-slate-200 py-2.5 font-semibold text-slate-800 hover:bg-slate-300"
              >
                No
              </button>
              <button
                onClick={() => handlePurchaseResponse('negotiating')}
                disabled={loading}
                className="w-full rounded-lg border border-reride-orange py-2.5 font-semibold text-reride-orange"
              >
                Still Negotiating
              </button>
            </div>
          </>
        ) : (
          <>
            <h2 className="mb-2 text-lg font-bold text-reride-text-dark dark:text-white">
              Need Help?
            </h2>
            <p className="mb-4 text-sm text-slate-600 dark:text-slate-300">
              Would you like assistance with any of these?
            </p>
            <div className="mb-4 space-y-2">
              {[
                { id: 'rc_transfer', label: 'RC Transfer' },
                { id: 'sale_agreement', label: 'Sale Agreement' },
                { id: 'complaint_support', label: 'Complaint Support' },
                { id: 'insurance_transfer', label: 'Insurance Transfer' },
                ...DEAL_ASSISTANCE_PACKAGES.map(p => ({
                  id: p.id,
                  label: `${p.name} (₹${p.price})`,
                })),
              ].map(svc => (
                <label
                  key={svc.id}
                  className="flex cursor-pointer items-center gap-2 rounded-lg border p-2 hover:bg-slate-50"
                >
                  <input
                    type="checkbox"
                    checked={selectedServices.includes(svc.id)}
                    onChange={() => toggleService(svc.id)}
                    className="rounded text-reride-orange"
                  />
                  <span className="text-sm">{svc.label}</span>
                </label>
              ))}
            </div>
            <button
              onClick={handleServicesSubmit}
              disabled={loading}
              className="w-full rounded-lg bg-reride-orange py-2.5 font-semibold text-white"
            >
              Submit
            </button>
          </>
        )}
        <button
          onClick={onClose}
          className="mt-2 w-full py-2 text-sm text-slate-500 hover:text-slate-700"
        >
          Dismiss
        </button>
        <p className="mt-2 text-center text-xs text-slate-400">Lead: {leadId}</p>
      </div>
    </ModalShell>
  );
};

export default DealSurveyModal;
