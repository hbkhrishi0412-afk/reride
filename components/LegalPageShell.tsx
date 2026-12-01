import React from 'react';
import WebsitePageShell from './WebsitePageShell';

interface LegalPageShellProps {
  title: string;
  children: React.ReactNode;
}

/** Shared layout for static legal / policy pages. */
const LegalPageShell: React.FC<LegalPageShellProps> = ({ title, children }) => (
  <WebsitePageShell narrow="4xl">
    <div className="rounded-xl bg-white p-4 shadow-lg sm:p-8 md:p-12">
      <div className="mb-6 text-center sm:mb-10">
        <h1 className="mb-3 break-words text-2xl font-extrabold text-reride-text-dark sm:text-3xl md:text-4xl">
          {title}
        </h1>
        <p className="text-sm text-gray-600 sm:text-base">
          Last updated:{' '}
          {new Date().toLocaleDateString('en-IN', {
            year: 'numeric',
            month: 'long',
            day: 'numeric',
          })}
        </p>
      </div>
      <div className="prose prose-sm sm:prose-lg prose-responsive max-w-none break-words text-gray-700">
        {children}
      </div>
    </div>
  </WebsitePageShell>
);

export default LegalPageShell;
