import React from 'react';
import WebsitePageShell from './WebsitePageShell';
import {
  legalEntityName,
  grievanceEmail,
  registeredAddressIndia,
  privacyEmail,
  supportEmail,
} from '../constants/legalContact';

const PrivacyPolicyPage: React.FC = () => {
  return (
    <WebsitePageShell narrow="4xl">
      <div className="rounded-xl bg-white p-8 shadow-lg md:p-12">
        <div className="mb-12 text-center">
          <h1 className="mb-4 text-4xl font-extrabold text-reride-text-dark md:text-5xl">
            Privacy Policy
          </h1>
          <p className="text-lg text-gray-600">
            Last Updated:{' '}
            {new Date().toLocaleDateString('en-US', {
              year: 'numeric',
              month: 'long',
              day: 'numeric',
            })}
          </p>
        </div>

        <div className="prose prose-lg max-w-none">
          <section className="mb-8">
            <h2 className="mb-4 text-2xl font-bold text-reride-text-dark">1. Introduction</h2>
            <p className="mb-4 leading-relaxed text-gray-700">
              Welcome to ReRide ("we," "our," or "us"). We are committed to protecting your privacy
              and ensuring you have a positive experience on our platform. This Privacy Policy
              explains how we collect, use, disclose, and safeguard your information when you use
              our website and mobile application (collectively, the "Service").
            </p>
            <p className="leading-relaxed text-gray-700">
              By using our Service, you agree to the collection and use of information in accordance
              with this policy. If you do not agree with our policies and practices, please do not
              use our Service.
            </p>
          </section>

          <section className="mb-8">
            <h2 className="mb-4 text-2xl font-bold text-reride-text-dark">
              2. Information We Collect
            </h2>

            <h3 className="mb-3 mt-6 text-xl font-semibold text-reride-text-dark">
              2.1 Personal Information
            </h3>
            <p className="mb-4 leading-relaxed text-gray-700">
              We collect information that you provide directly to us, including:
            </p>
            <ul className="mb-4 ml-4 list-inside list-disc space-y-2 text-gray-700">
              <li>Name, email address, phone number, and postal address</li>
              <li>Account credentials (username, password)</li>
              <li>
                Payment information (processed securely through third-party payment processors)
              </li>
              <li>Profile information (profile picture, bio, dealership information)</li>
              <li>Vehicle listing information (photos, descriptions, pricing)</li>
              <li>Communications with other users through our platform</li>
              <li>Support requests and feedback</li>
            </ul>

            <h3 className="mb-3 mt-6 text-xl font-semibold text-reride-text-dark">
              2.2 Automatically Collected Information
            </h3>
            <p className="mb-4 leading-relaxed text-gray-700">
              When you access our Service, we automatically collect certain information, including:
            </p>
            <ul className="mb-4 ml-4 list-inside list-disc space-y-2 text-gray-700">
              <li>Device information (device type, operating system, unique device identifiers)</li>
              <li>Log data (IP address, browser type, pages visited, time and date of visits)</li>
              <li>Location data (with your permission, for location-based services)</li>
              <li>Usage data (features used, interactions, search queries)</li>
              <li>Cookies and similar tracking technologies</li>
            </ul>

            <h3 className="mb-3 mt-6 text-xl font-semibold text-reride-text-dark">
              2.3 Information from Third Parties
            </h3>
            <p className="mb-4 leading-relaxed text-gray-700">
              We may receive information about you from third-party services, such as:
            </p>
            <ul className="mb-4 ml-4 list-inside list-disc space-y-2 text-gray-700">
              <li>Social media platforms (when you sign in with social accounts)</li>
              <li>Payment processors (transaction information)</li>
              <li>Analytics providers (usage statistics)</li>
              <li>Verification services (identity verification)</li>
            </ul>
          </section>

          <section className="mb-8">
            <h2 className="mb-4 text-2xl font-bold text-reride-text-dark">
              3. How We Use Your Information
            </h2>
            <p className="mb-4 leading-relaxed text-gray-700">
              We use the information we collect to:
            </p>
            <ul className="mb-4 ml-4 list-inside list-disc space-y-2 text-gray-700">
              <li>Provide, maintain, and improve our Service</li>
              <li>Process transactions and send related information</li>
              <li>Create and manage your account</li>
              <li>Facilitate communication between buyers and sellers</li>
              <li>Send you service-related notifications and updates</li>
              <li>Respond to your inquiries and provide customer support</li>
              <li>Detect, prevent, and address technical issues and fraudulent activity</li>
              <li>Personalize your experience and show relevant content</li>
              <li>Send marketing communications (with your consent)</li>
              <li>Comply with legal obligations and enforce our terms</li>
              <li>Conduct analytics and research to improve our Service</li>
            </ul>
          </section>

          <section className="mb-8">
            <h2 className="mb-4 text-2xl font-bold text-reride-text-dark">
              4. Information Sharing and Disclosure
            </h2>
            <p className="mb-4 leading-relaxed text-gray-700">
              We do not sell your personal information. We may share your information in the
              following circumstances:
            </p>

            <h3 className="mb-3 mt-6 text-xl font-semibold text-reride-text-dark">
              4.1 With Other Users
            </h3>
            <ul className="mb-4 ml-4 list-inside list-disc space-y-2 text-gray-700">
              <li>
                Your public profile information (name, profile picture, ratings) is visible to other
                users
              </li>
              <li>Vehicle listings you create are publicly visible</li>
              <li>
                Contact information may be shared when you initiate communication with other users
              </li>
            </ul>

            <h3 className="mb-3 mt-6 text-xl font-semibold text-reride-text-dark">
              4.2 With Service Providers
            </h3>
            <p className="mb-4 leading-relaxed text-gray-700">
              We may share information with third-party service providers who perform services on
              our behalf, including:
            </p>
            <ul className="mb-4 ml-4 list-inside list-disc space-y-2 text-gray-700">
              <li>Payment processors</li>
              <li>Cloud hosting providers</li>
              <li>Analytics providers</li>
              <li>Email service providers</li>
              <li>Customer support platforms</li>
            </ul>

            <h3 className="mb-3 mt-6 text-xl font-semibold text-reride-text-dark">
              4.3 Legal Requirements
            </h3>
            <p className="mb-4 leading-relaxed text-gray-700">
              We may disclose your information if required by law or in response to valid requests
              by public authorities.
            </p>

            <h3 className="mb-3 mt-6 text-xl font-semibold text-reride-text-dark">
              4.4 Business Transfers
            </h3>
            <p className="mb-4 leading-relaxed text-gray-700">
              In the event of a merger, acquisition, or sale of assets, your information may be
              transferred to the acquiring entity.
            </p>
          </section>

          <section className="mb-8">
            <h2 className="mb-4 text-2xl font-bold text-reride-text-dark">5. Data Security</h2>
            <p className="mb-4 leading-relaxed text-gray-700">
              We implement appropriate technical and organizational measures to protect your
              personal information against unauthorized access, alteration, disclosure, or
              destruction. However, no method of transmission over the Internet or electronic
              storage is 100% secure. While we strive to use commercially acceptable means to
              protect your information, we cannot guarantee absolute security.
            </p>
            <p className="leading-relaxed text-gray-700">
              We use encryption, secure socket layer (SSL) technology, and other industry-standard
              security measures to safeguard your data.
            </p>
          </section>

          <section className="mb-8">
            <h2 className="mb-4 text-2xl font-bold text-reride-text-dark">
              6. Your Rights and Choices
            </h2>
            <p className="mb-4 leading-relaxed text-gray-700">
              Depending on your location, you may have certain rights regarding your personal
              information, including:
            </p>
            <ul className="mb-4 ml-4 list-inside list-disc space-y-2 text-gray-700">
              <li>
                <strong>Access:</strong> Request access to your personal information
              </li>
              <li>
                <strong>Correction:</strong> Request correction of inaccurate information
              </li>
              <li>
                <strong>Deletion:</strong> Request deletion of your personal information (
                <a href="/delete-account" className="text-blue-600 hover:underline">
                  how to delete your account
                </a>
                )
              </li>
              <li>
                <strong>Portability:</strong> Request transfer of your data to another service
              </li>
              <li>
                <strong>Objection:</strong> Object to processing of your personal information
              </li>
              <li>
                <strong>Withdrawal of Consent:</strong> Withdraw consent where processing is based
                on consent
              </li>
            </ul>
            <p className="leading-relaxed text-gray-700">
              To exercise these rights, please contact us using the information provided in the
              "Contact Us" section below.
            </p>
          </section>

          <section className="mb-8">
            <h2 className="mb-4 text-2xl font-bold text-reride-text-dark">
              7. Cookies and Tracking Technologies
            </h2>
            <p className="mb-4 leading-relaxed text-gray-700">
              We use cookies and similar tracking technologies to track activity on our Service and
              store certain information. You can instruct your browser to refuse all cookies or to
              indicate when a cookie is being sent. However, if you do not accept cookies, you may
              not be able to use some portions of our Service.
            </p>
            <p className="leading-relaxed text-gray-700">
              We use both session cookies (which expire when you close your browser) and persistent
              cookies (which remain until deleted or expired).
            </p>
          </section>

          <section className="mb-8">
            <h2 className="mb-4 text-2xl font-bold text-reride-text-dark">8. Children's Privacy</h2>
            <p className="mb-4 leading-relaxed text-gray-700">
              Our Service is not intended for children under the age of 18. We do not knowingly
              collect personal information from children under 18. If you are a parent or guardian
              and believe your child has provided us with personal information, please contact us
              immediately.
            </p>
          </section>

          <section className="mb-8">
            <h2 className="mb-4 text-2xl font-bold text-reride-text-dark">
              9. International Data Transfers
            </h2>
            <p className="mb-4 leading-relaxed text-gray-700">
              Your information may be transferred to and maintained on computers located outside of
              your state, province, country, or other governmental jurisdiction where data
              protection laws may differ. By using our Service, you consent to the transfer of your
              information to our facilities and those third parties with whom we share it as
              described in this policy.
            </p>
          </section>

          <section className="mb-8">
            <h2 className="mb-4 text-2xl font-bold text-reride-text-dark">
              10. Changes to This Privacy Policy
            </h2>
            <p className="mb-4 leading-relaxed text-gray-700">
              We may update our Privacy Policy from time to time. We will notify you of any changes
              by posting the new Privacy Policy on this page and updating the "Last Updated" date.
              You are advised to review this Privacy Policy periodically for any changes.
            </p>
            <p className="leading-relaxed text-gray-700">
              Changes to this Privacy Policy are effective when they are posted on this page.
            </p>
          </section>

          <section className="mb-8">
            <h2 className="mb-4 text-2xl font-bold text-reride-text-dark">
              11. Grievance Officer &amp; India (DPDP)
            </h2>
            <p className="mb-4 leading-relaxed text-gray-700">
              If you are located in India and have concerns about how we process your personal data
              under the Digital Personal Data Protection Act, 2023 (DPDP Act) or applicable consumer
              laws, you may contact our Grievance Officer:
            </p>
            <div className="mb-4 rounded-lg bg-gray-50 p-6">
              <p className="mb-2 text-gray-700">
                <strong>Legal entity:</strong> {legalEntityName}
              </p>
              <p className="mb-2 text-gray-700">
                <strong>Grievance Officer:</strong> Data Protection Officer, {legalEntityName}
              </p>
              <p className="mb-2 text-gray-700">
                <strong>Email:</strong>{' '}
                <a href={`mailto:${grievanceEmail}`} className="text-blue-600 hover:underline">
                  {grievanceEmail}
                </a>
              </p>
              <p className="mb-2 text-gray-700">
                <strong>Response time:</strong> We aim to acknowledge complaints within 7 business
                days.
              </p>
              <p className="text-gray-700">
                <strong>Registered address (India):</strong> {registeredAddressIndia}
              </p>
            </div>
            <p className="text-sm leading-relaxed text-gray-700">
              You may also raise privacy-related requests (access, correction, deletion where
              applicable) using the same email. Nothing in this section limits your rights under
              applicable law.
            </p>
          </section>

          <section className="mb-8">
            <h2 className="mb-4 text-2xl font-bold text-reride-text-dark">12. Contact Us</h2>
            <p className="mb-4 leading-relaxed text-gray-700">
              If you have any questions about this Privacy Policy, please contact us:
            </p>
            <div className="rounded-lg bg-gray-50 p-6">
              <p className="mb-2 text-gray-700">
                <strong>Privacy:</strong>{' '}
                <a href={`mailto:${privacyEmail}`} className="text-blue-600 hover:underline">
                  {privacyEmail}
                </a>
              </p>
              <p className="mb-2 text-gray-700">
                <strong>Support:</strong>{' '}
                <a href={`mailto:${supportEmail}`} className="text-blue-600 hover:underline">
                  {supportEmail}
                </a>
              </p>
              <p className="text-gray-700">
                <strong>Address:</strong> {registeredAddressIndia}
              </p>
            </div>
          </section>

          <section className="border-t border-gray-200 pt-8">
            <h2 className="mb-4 text-2xl font-bold text-reride-text-dark">Related policies</h2>
            <p className="mb-3 text-sm leading-relaxed text-gray-700">
              See also our{' '}
              <a href="/cookie-policy" className="text-blue-600 hover:underline">
                Cookie Policy
              </a>{' '}
              and{' '}
              <a href="/terms-of-service" className="text-blue-600 hover:underline">
                Terms of Service
              </a>
              .
            </p>
          </section>
        </div>
      </div>
    </WebsitePageShell>
  );
};

export default PrivacyPolicyPage;
