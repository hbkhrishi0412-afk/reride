import React from 'react';
import { useTranslation } from 'react-i18next';
import { View } from '../types.js';

interface NotFoundPageProps {
  onNavigate: (view: View) => void;
  currentUser?: { role?: string } | null;
}

const NotFoundPage: React.FC<NotFoundPageProps> = ({ onNavigate, currentUser }) => {
  const { t } = useTranslation();
  const isBuyer = currentUser?.role === 'customer';

  return (
    <div
      className="flex min-h-[calc(100vh-140px)] items-center justify-center px-4 pb-24 lg:pb-8"
      data-testid="not-found-page"
    >
      <div className="max-w-lg text-center">
        <p className="mb-2 text-6xl font-extrabold text-gray-200" aria-hidden>
          404
        </p>
        <h1 className="mb-3 text-2xl font-bold text-gray-800 md:text-3xl">
          {t('notFound.title', { defaultValue: 'Page not found' })}
        </h1>
        <p className="mb-8 leading-relaxed text-gray-500">
          {t('notFound.body', {
            defaultValue:
              "This link doesn't exist or may have moved. Try browsing vehicles or head to your deal dashboard.",
          })}
        </p>
        <div className="flex flex-wrap justify-center gap-3">
          <button
            type="button"
            onClick={() => onNavigate(View.HOME)}
            className="btn-brand-primary min-h-[44px] px-4"
          >
            {t('notFound.home', { defaultValue: 'Go home' })}
          </button>
          <button
            type="button"
            onClick={() => onNavigate(View.USED_CARS)}
            className="min-h-[44px] rounded-lg border border-gray-300 px-4 py-2 font-medium text-gray-700 hover:bg-gray-50"
          >
            {t('notFound.browse', { defaultValue: 'Browse vehicles' })}
          </button>
          {isBuyer && (
            <button
              type="button"
              onClick={() => onNavigate(View.BUYER_DASHBOARD)}
              className="min-h-[44px] rounded-lg border border-blue-200 px-4 py-2 font-medium text-blue-700 hover:bg-blue-50"
            >
              {t('notFound.myDeals', { defaultValue: 'My deals' })}
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigate(View.HELP_CENTER)}
            className="min-h-[44px] rounded-lg border border-gray-300 px-4 py-2 font-medium text-gray-700 hover:bg-gray-50"
          >
            {t('notFound.help', { defaultValue: 'Help center' })}
          </button>
          <button
            type="button"
            onClick={() => onNavigate(View.SUPPORT)}
            className="min-h-[44px] rounded-lg border border-gray-300 px-4 py-2 font-medium text-gray-700 hover:bg-gray-50"
          >
            {t('notFound.support', { defaultValue: 'Contact support' })}
          </button>
        </div>
      </div>
    </div>
  );
};

export default NotFoundPage;
