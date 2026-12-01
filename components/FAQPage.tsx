import React, { useState, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { FAQItem } from '../types';
import WebsitePageShell from './WebsitePageShell';

interface FAQPageProps {
  faqItems: FAQItem[];
}

const FAQPage: React.FC<FAQPageProps> = ({ faqItems }) => {
  const { t } = useTranslation();
  const [searchTerm, setSearchTerm] = useState('');
  const [openItem, setOpenItem] = useState<number | string | null>(null);

  const filteredAndGroupedFAQs = useMemo(() => {
    const filtered = faqItems.filter(
      item =>
        item.question.toLowerCase().includes(searchTerm.toLowerCase()) ||
        item.answer.toLowerCase().includes(searchTerm.toLowerCase())
    );

    return filtered.reduce(
      (acc, item) => {
        const category = item.category;
        if (!acc[category]) {
          acc[category] = [];
        }
        acc[category].push(item);
        return acc;
      },
      {} as Record<string, FAQItem[]>
    );
  }, [faqItems, searchTerm]);

  const toggleItem = (id: number | string) => {
    setOpenItem(openItem === id ? null : id);
  };

  return (
    <WebsitePageShell narrow="4xl">
      <div className="mb-12 text-center">
        <h1 className="text-4xl font-extrabold text-reride-text-dark md:text-5xl dark:text-reride-text-dark">
          Frequently Asked Questions
        </h1>
        <p className="mt-4 text-lg text-brand-gray-600 dark:text-reride-text">
          {t('faq.page.subtitle', {
            defaultValue:
              'Answers about deals, RC transfer, buying, selling, and safety — aligned with how ReRide actually works.',
          })}
        </p>
      </div>

      <div className="mb-8">
        <input
          type="search"
          placeholder="Search questions..."
          value={searchTerm}
          onChange={e => setSearchTerm(e.target.value)}
          className="w-full rounded-xl border border-gray-300 bg-white p-4 text-lg focus:outline-none dark:border-gray-300 dark:bg-brand-gray-700"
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

      <div className="space-y-8">
        {Object.entries(filteredAndGroupedFAQs).map(([category, items]) => (
          <div key={category}>
            <h2 className="mb-4 border-b border-gray-200 pb-2 text-2xl font-bold text-reride-text-dark dark:border-gray-200 dark:text-reride-text-dark">
              {category}
            </h2>
            <div className="space-y-4">
              {(items as FAQItem[]).map(item => (
                <div
                  key={item.id}
                  className="border-b border-gray-200 last:border-b-0 dark:border-gray-200"
                >
                  <button
                    onClick={() => toggleItem(item.id)}
                    className="flex w-full items-center justify-between py-4 text-left focus:outline-none"
                    aria-expanded={openItem === item.id}
                  >
                    <span className="text-lg font-semibold text-reride-text-dark dark:text-reride-text-dark">
                      {item.question}
                    </span>
                    <svg
                      className={`h-6 w-6 text-reride-text transition-transform ${
                        openItem === item.id ? 'rotate-180 transform' : ''
                      }`}
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth="2"
                        d="M19 9l-7 7-7-7"
                      />
                    </svg>
                  </button>
                  {openItem === item.id && (
                    <div className="animate-fade-in pb-4 text-brand-gray-600 dark:text-reride-text-dark">
                      <p>{item.answer}</p>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        ))}
        {Object.keys(filteredAndGroupedFAQs).length === 0 && (
          <div className="py-10 text-center">
            {faqItems.length === 0 ? (
              <div>
                <p className="mb-2 text-lg text-reride-text">No FAQs available yet.</p>
                <p className="text-sm text-gray-500">
                  FAQs will appear here once they are added to the system.
                </p>
              </div>
            ) : (
              <p className="text-lg text-reride-text">No questions found matching your search.</p>
            )}
          </div>
        )}
      </div>
    </WebsitePageShell>
  );
};

export default FAQPage;
