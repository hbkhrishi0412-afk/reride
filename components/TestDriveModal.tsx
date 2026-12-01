import React, { useState } from 'react';
import { ModalBackdrop } from './primitives/Pressable';

interface TestDriveModalProps {
  onClose: () => void;
  onSubmit: (details: { date: string; time: string }) => void;
}

const TestDriveModal: React.FC<TestDriveModalProps> = ({ onClose, onSubmit }) => {
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [error, setError] = useState('');

  const getTodayString = () => {
    const today = new Date();
    return today.toISOString().split('T')[0];
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!date || !time) {
      setError('Please select both a date and a time.');
      return;
    }
    setError('');
    onSubmit({ date, time });
  };

  return (
    <ModalBackdrop
      onClose={onClose}
      className="animate-fade-in fixed inset-0 z-[1300] flex items-center justify-center p-4"
      backdropClassName="absolute inset-0 bg-black/70"
    >
      <div className="w-full max-w-md rounded-xl bg-white shadow-2xl">
        <form onSubmit={handleSubmit}>
          <div className="p-6">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-2xl font-bold text-reride-text-dark dark:text-reride-text-dark">
                Book a Test Drive
              </h2>
              <button
                type="button"
                onClick={onClose}
                className="text-3xl text-gray-400 hover:text-reride-text-dark dark:hover:text-white"
              >
                &times;
              </button>
            </div>
            <p className="mb-6 text-brand-gray-600 dark:text-reride-text">
              Select your preferred date and time. The seller will confirm your request via chat.
            </p>
            <div className="space-y-4">
              <div>
                <label
                  htmlFor="test-drive-date"
                  className="block text-sm font-medium text-reride-text-dark dark:text-reride-text-dark"
                >
                  Preferred Date
                </label>
                <input
                  type="date"
                  id="test-drive-date"
                  value={date}
                  onChange={e => setDate(e.target.value)}
                  min={getTodayString()}
                  required
                  className="mt-1 w-full rounded-lg border border-gray-300 bg-white p-3 dark:border-gray-300 dark:bg-brand-gray-700"
                  onFocus={e => {
                    e.currentTarget.style.borderColor = 'var(--reride-orange)';
                    e.currentTarget.style.boxShadow = '0 0 0 2px rgba(255, 107, 53, 0.1)';
                  }}
                  onBlur={e => {
                    e.currentTarget.style.borderColor = '';
                    e.currentTarget.style.boxShadow = '';
                  }}
                />
              </div>
              <div>
                <label
                  htmlFor="test-drive-time"
                  className="block text-sm font-medium text-reride-text-dark dark:text-reride-text-dark"
                >
                  Preferred Time
                </label>
                <input
                  type="time"
                  id="test-drive-time"
                  value={time}
                  onChange={e => setTime(e.target.value)}
                  required
                  className="mt-1 w-full rounded-lg border border-gray-300 bg-white p-3 dark:border-gray-300 dark:bg-brand-gray-700"
                  onFocus={e => {
                    e.currentTarget.style.borderColor = 'var(--reride-orange)';
                    e.currentTarget.style.boxShadow = '0 0 0 2px rgba(255, 107, 53, 0.1)';
                  }}
                  onBlur={e => {
                    e.currentTarget.style.borderColor = '';
                    e.currentTarget.style.boxShadow = '';
                  }}
                />
              </div>
              {error && <p className="text-sm text-reride-orange">{error}</p>}
            </div>
          </div>
          <div className="flex justify-end rounded-b-xl bg-white px-6 py-4 dark:bg-white/50">
            <button
              type="submit"
              className="btn-brand-primary rounded-lg px-6 py-2 font-bold text-white transition-colors"
            >
              Send Request
            </button>
          </div>
        </form>
      </div>
    </ModalBackdrop>
  );
};

export default TestDriveModal;
