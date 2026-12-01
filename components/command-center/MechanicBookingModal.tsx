import React, { useState } from 'react';
import type { DealLead } from '../../types.js';
import { bookDealInspection } from '../../services/dealService.js';
import { ModalShell } from '../primitives/ModalShell';

export interface MechanicBookingModalProps {
  lead: DealLead;
  onClose: () => void;
  onBooked: (lead: DealLead) => void;
  onNotify?: (message: string, type?: 'success' | 'error') => void;
}

const TIME_SLOTS = ['09:00', '10:00', '11:00', '12:00', '14:00', '15:00', '16:00', '17:00'];

export const MechanicBookingModal: React.FC<MechanicBookingModalProps> = ({
  lead,
  onClose,
  onBooked,
  onNotify,
}) => {
  const [scheduledDate, setScheduledDate] = useState('');
  const [scheduledTime, setScheduledTime] = useState('10:00');
  const [address, setAddress] = useState(lead.metadata.inspection?.address || '');
  const [notes, setNotes] = useState('');
  const [mechanicName, setMechanicName] = useState('');
  const [loading, setLoading] = useState(false);

  const minDate = new Date().toISOString().slice(0, 10);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!scheduledDate || !address.trim()) {
      onNotify?.('Please select a date and enter the inspection address.', 'error');
      return;
    }
    setLoading(true);
    try {
      const { lead: updated } = await bookDealInspection({
        leadId: lead.id,
        scheduledDate,
        scheduledTime,
        address: address.trim(),
        notes: notes.trim() || undefined,
        mechanicName: mechanicName.trim() || undefined,
      });
      onNotify?.('Mechanic visit scheduled successfully.', 'success');
      onBooked(updated);
      onClose();
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Booking failed', 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <ModalShell isOpen onClose={onClose} aria-label="Close mechanic booking dialog">
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white shadow-xl dark:bg-white">
        <div className="border-b border-slate-200 px-5 py-4 dark:border-gray-200">
          <h3 className="text-lg font-bold text-slate-900">Book mechanic inspection</h3>
          <p className="mt-1 font-mono text-xs text-slate-500">{lead.id}</p>
        </div>
        <form onSubmit={e => void handleSubmit(e)} className="space-y-4 p-5">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">Date</label>
            <input
              type="date"
              min={minDate}
              value={scheduledDate}
              onChange={e => setScheduledDate(e.target.value)}
              required
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-gray-200 dark:bg-gray-50"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">Time slot</label>
            <select
              value={scheduledTime}
              onChange={e => setScheduledTime(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-gray-200 dark:bg-gray-50"
            >
              {TIME_SLOTS.map(t => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">
              Inspection address
            </label>
            <textarea
              value={address}
              onChange={e => setAddress(e.target.value)}
              rows={2}
              placeholder="Where should the mechanic inspect the vehicle?"
              required
              className="w-full resize-none rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-gray-200 dark:bg-gray-50"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">
              Preferred mechanic (optional)
            </label>
            <input
              type="text"
              value={mechanicName}
              onChange={e => setMechanicName(e.target.value)}
              placeholder="Any certified mechanic"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-gray-200 dark:bg-gray-50"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">
              Notes (optional)
            </label>
            <textarea
              value={notes}
              onChange={e => setNotes(e.target.value)}
              rows={2}
              placeholder="Specific areas to check, access instructions…"
              className="w-full resize-none rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-gray-200 dark:bg-gray-50"
            />
          </div>
          <div className="flex gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 rounded-xl border border-slate-200 py-2.5 text-sm font-semibold text-slate-600"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="flex-1 rounded-xl bg-reride-orange py-2.5 text-sm font-bold text-white disabled:opacity-50"
            >
              {loading ? 'Booking…' : 'Schedule visit'}
            </button>
          </div>
        </form>
      </div>
    </ModalShell>
  );
};

export default MechanicBookingModal;
