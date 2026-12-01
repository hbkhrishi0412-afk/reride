import React, { useState, useEffect, useRef } from 'react';
import type { User, SupportTicket } from '../types';
import AutoT from './AutoT';
import { useAutoT } from '../hooks/useAutoT';
import WebsitePageShell from './WebsitePageShell';

interface SupportPageProps {
  currentUser: User | null;
  onSubmitTicket: (
    ticketData: Omit<SupportTicket, 'id' | 'createdAt' | 'updatedAt' | 'replies' | 'status'>
  ) => void | Promise<boolean>;
}

const SupportPage: React.FC<SupportPageProps> = ({ currentUser, onSubmitTicket }) => {
  const [formData, setFormData] = useState({
    name: currentUser?.name || '',
    email: currentUser?.email || '',
    subject: '',
    message: '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const timeoutRef = useRef<NodeJS.Timeout | null>(null);
  const namePlaceholder = useAutoT('support.form.namePlaceholder');
  const emailPlaceholder = useAutoT('support.form.emailPlaceholder');
  const subjectPlaceholder = useAutoT('support.form.subjectPlaceholder');
  const messagePlaceholder = useAutoT('support.form.messagePlaceholder');

  // Keep name/email aligned with session when auth loads after mount (avoids 403: ticket email ≠ JWT email).
  useEffect(() => {
    if (!currentUser?.email) return;
    setFormData(prev => ({
      ...prev,
      name: currentUser.name || prev.name,
      email: currentUser.email,
    }));
  }, [currentUser?.email, currentUser?.name]);

  // Prefill from stored support intent (e.g., service package booking)
  useEffect(() => {
    try {
      const raw = localStorage.getItem('supportPrefill');
      if (raw) {
        const prefill = JSON.parse(raw);
        setFormData(prev => ({
          ...prev,
          subject: prefill.subject || prev.subject,
          message: prefill.message || prev.message,
        }));
        localStorage.removeItem('supportPrefill');
      }
    } catch {
      // ignore prefill errors
    }
  }, []);

  // Cleanup timeout on unmount to prevent memory leaks
  useEffect(() => {
    return () => {
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
      }
    };
  }, []); // Empty dependency array means this only runs on mount/unmount

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
    // Clear error for this field when user starts typing
    if (errors[name]) {
      setErrors(prev => {
        const newErrors = { ...prev };
        delete newErrors[name];
        return newErrors;
      });
    }
  };

  const validateForm = () => {
    const newErrors: Record<string, string> = {};

    if (!formData.name.trim()) {
      newErrors.name = 'Name is required';
    }

    if (!formData.email.trim()) {
      newErrors.email = 'Email is required';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email)) {
      newErrors.email = 'Please enter a valid email address';
    }

    if (!formData.subject.trim()) {
      newErrors.subject = 'Subject is required';
    } else if (formData.subject.trim().length < 5) {
      newErrors.subject = 'Subject must be at least 5 characters';
    }

    if (!formData.message.trim()) {
      newErrors.message = 'Message is required';
    } else if (formData.message.trim().length < 10) {
      newErrors.message = 'Message must be at least 10 characters';
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!validateForm()) {
      return;
    }

    setIsSubmitting(true);
    setErrors(prev => {
      const next = { ...prev };
      delete next.submit;
      return next;
    });

    try {
      const ticketEmail = (currentUser?.email || formData.email).trim();
      const ok = await Promise.resolve(
        onSubmitTicket({
          userName: formData.name,
          userEmail: ticketEmail,
          subject: formData.subject,
          message: formData.message,
        })
      );
      if (ok === false) {
        setErrors({ submit: 'Failed to submit support ticket. Please try again.' });
        return;
      }

      // Reset form
      setFormData({
        name: currentUser?.name || '',
        email: currentUser?.email || '',
        subject: '',
        message: '',
      });

      setIsSuccess(true);
      // Clear any existing timeout before setting a new one
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
      }
      timeoutRef.current = setTimeout(() => setIsSuccess(false), 5000);
    } catch (err) {
      setErrors({ submit: 'Failed to submit ticket. Please try again.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const formInputClass = (hasError: boolean, isDisabled: boolean = false) =>
    `block w-full px-4 py-3 border rounded-xl transition-all duration-200 text-sm shadow-sm ${
      isDisabled
        ? 'bg-slate-50 text-slate-500 cursor-not-allowed border-slate-200'
        : hasError
          ? 'border-red-300 bg-red-50 focus:border-red-400 focus:ring-2 focus:ring-red-200'
          : 'border-slate-200 bg-white hover:border-indigo-200 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100'
    } focus:outline-none text-slate-900 placeholder-slate-400`;

  const messageLength = formData.message.length;
  const maxMessageLength = 2000;

  return (
    <WebsitePageShell
      className="min-h-screen bg-gradient-to-b from-slate-50 via-white to-indigo-50"
      noPadding
    >
      <div className="relative py-10 md:py-14">
        <div className="absolute inset-0 -z-10">
          <div className="absolute -right-12 -top-10 h-64 w-64 rounded-full bg-indigo-200/40 blur-3xl" />
          <div className="absolute -bottom-16 -left-10 h-72 w-72 rounded-full bg-sky-200/30 blur-3xl" />
        </div>

        <div className="mb-8 flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-3">
            <div className="inline-flex items-center gap-2 rounded-full bg-indigo-100 px-3 py-1 text-xs font-bold text-indigo-800">
              <span className="h-2 w-2 animate-pulse rounded-full bg-indigo-500" />
              <AutoT i18nKey="support.badge" />
            </div>
            <h1 className="text-3xl font-black tracking-tight text-slate-900 md:text-4xl">
              <AutoT i18nKey="support.hero.title" />
            </h1>
            <p className="max-w-2xl text-base text-slate-600">
              <AutoT i18nKey="support.hero.subtitle" as="span" />
            </p>
            <div className="flex flex-wrap gap-3 text-sm">
              <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-sm">
                <svg
                  className="h-4 w-4 text-emerald-600"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                  />
                </svg>
                <span className="font-semibold text-slate-800">
                  <AutoT i18nKey="support.stat.response" />
                </span>
              </div>
              <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-sm">
                <svg
                  className="h-4 w-4 text-indigo-600"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M5 13l4 4L19 7"
                  />
                </svg>
                <span className="font-semibold text-slate-800">
                  <AutoT i18nKey="support.stat.satisfaction" />
                </span>
              </div>
            </div>
          </div>

          <div className="hidden items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm md:flex">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-indigo-100 text-sm font-bold text-indigo-700">
              24/7
            </div>
            <div>
              <div className="text-sm font-semibold text-slate-900">
                <AutoT i18nKey="support.urgent.title" />
              </div>
              <div className="text-xs text-slate-600">
                <AutoT i18nKey="support.urgent.body" />
              </div>
            </div>
          </div>
        </div>

        <div className="grid gap-6 lg:grid-cols-[1.05fr_0.95fr]">
          {/* Info / shortcuts */}
          <div className="space-y-4">
            <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-indigo-600 via-indigo-500 to-blue-500 p-6 text-white shadow-xl">
              <div className="absolute -top-6 right-4 h-24 w-24 rounded-full bg-white/10 blur-2xl" />
              <div className="absolute -left-6 bottom-0 h-24 w-24 rounded-full bg-white/10 blur-2xl" />
              <div className="relative space-y-3">
                <div className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-bold uppercase tracking-wide">
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
                    />
                  </svg>
                  <AutoT i18nKey="support.card.badge" />
                </div>
                <h2 className="text-xl font-black leading-tight">
                  <AutoT i18nKey="support.card.title" />
                </h2>
                <p className="text-sm leading-relaxed text-indigo-100">
                  <AutoT i18nKey="support.card.body" as="span" />
                </p>
                <div className="grid grid-cols-2 gap-3 text-sm">
                  {[
                    { labelKey: 'support.category.service', icon: '🧽' },
                    { labelKey: 'support.category.buySell', icon: '🚗' },
                    { labelKey: 'support.category.payments', icon: '💳' },
                    { labelKey: 'support.category.app', icon: '📱' },
                  ].map(item => (
                    <div
                      key={item.labelKey}
                      className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/10 px-3 py-2 backdrop-blur"
                    >
                      <span className="text-base">{item.icon}</span>
                      <span>
                        <AutoT i18nKey={item.labelKey} />
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-indigo-600">
                    <AutoT i18nKey="support.quickReach.eyebrow" />
                  </p>
                  <h3 className="text-lg font-black text-slate-900">
                    <AutoT i18nKey="support.quickReach.title" />
                  </h3>
                </div>
                <div className="hidden h-10 w-10 items-center justify-center rounded-full bg-indigo-50 text-indigo-700 sm:flex">
                  <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M21 10a9.004 9.004 0 00-7-8.73V3a2 2 0 11-4 0V1.27A9.004 9.004 0 003 10v1l-1 2v1a2 2 0 002 2h4a3 3 0 006 0h4a2 2 0 002-2v-1l-1-2v-1z"
                    />
                  </svg>
                </div>
              </div>
              <div className="grid gap-3 text-sm sm:grid-cols-3">
                {[
                  {
                    titleKey: 'support.quickReach.call.title',
                    descKey: 'support.quickReach.call.desc',
                    action: '1-800-RERIDE',
                  },
                  {
                    titleKey: 'support.quickReach.whatsapp.title',
                    descKey: 'support.quickReach.whatsapp.desc',
                    action: 'Chat now',
                  },
                  {
                    titleKey: 'support.quickReach.email.title',
                    descKey: 'support.quickReach.email.desc',
                    actionKey: 'support.quickReach.openMail',
                  },
                ].map(item => (
                  <div
                    key={item.titleKey}
                    className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 transition-transform hover:-translate-y-0.5 hover:shadow-md"
                  >
                    <div className="font-semibold text-slate-900">
                      <AutoT i18nKey={item.titleKey} />
                    </div>
                    <div className="text-xs text-slate-600">
                      <AutoT i18nKey={item.descKey} />
                    </div>
                    <div className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-indigo-700">
                      {item.actionKey ? <AutoT i18nKey={item.actionKey} /> : item.action}
                      <svg
                        className="h-3.5 w-3.5"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M9 5l7 7-7 7"
                        />
                      </svg>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Form */}
          <div className="rounded-2xl border border-white/60 bg-white/90 p-6 shadow-2xl backdrop-blur-xl lg:p-7">
            {isSuccess && (
              <div className="animate-fade-in mb-4 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3">
                <svg
                  className="mt-0.5 h-4 w-4 flex-shrink-0 text-emerald-600"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
                  />
                </svg>
                <div className="flex-1">
                  <h3 className="mb-0.5 text-sm font-semibold text-emerald-800">
                    <AutoT i18nKey="support.success.title" />
                  </h3>
                  <p className="text-xs text-emerald-700">
                    <AutoT i18nKey="support.success.body" as="span" />
                  </p>
                </div>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="name" className="mb-1 block text-xs font-semibold text-slate-700">
                    <div className="flex items-center gap-1.5">
                      <svg
                        className="h-3.5 w-3.5 text-slate-500"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"
                        />
                      </svg>
                      <AutoT i18nKey="support.form.name" />
                    </div>
                  </label>
                  <input
                    type="text"
                    id="name"
                    name="name"
                    value={formData.name}
                    onChange={handleChange}
                    required
                    disabled={!!currentUser}
                    placeholder={namePlaceholder}
                    className={formInputClass(!!errors.name, !!currentUser)}
                  />
                  {errors.name && (
                    <p className="mt-1 flex items-center gap-1 text-xs text-red-600">
                      <svg
                        className="h-3 w-3"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                        />
                      </svg>
                      {errors.name}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="email"
                    className="mb-1 block text-xs font-semibold text-slate-700"
                  >
                    <div className="flex items-center gap-1.5">
                      <svg
                        className="h-3.5 w-3.5 text-slate-500"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"
                        />
                      </svg>
                      <AutoT i18nKey="support.form.email" />
                    </div>
                  </label>
                  <input
                    type="email"
                    id="email"
                    name="email"
                    value={formData.email}
                    onChange={handleChange}
                    required
                    disabled={!!currentUser}
                    placeholder={emailPlaceholder}
                    className={formInputClass(!!errors.email, !!currentUser)}
                  />
                  {errors.email && (
                    <p className="mt-1 flex items-center gap-1 text-xs text-red-600">
                      <svg
                        className="h-3 w-3"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                        />
                      </svg>
                      {errors.email}
                    </p>
                  )}
                </div>
              </div>

              <div>
                <label
                  htmlFor="subject"
                  className="mb-1 block text-xs font-semibold text-slate-700"
                >
                  <div className="flex items-center gap-1.5">
                    <svg
                      className="h-3.5 w-3.5 text-slate-500"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M7 8h10M7 12h10m-7 4h7"
                      />
                    </svg>
                    <AutoT i18nKey="support.form.subject" />
                  </div>
                </label>
                <input
                  type="text"
                  id="subject"
                  name="subject"
                  value={formData.subject}
                  onChange={handleChange}
                  required
                  placeholder={subjectPlaceholder}
                  className={formInputClass(!!errors.subject)}
                />
                {errors.subject && (
                  <p className="mt-1 flex items-center gap-1 text-xs text-red-600">
                    <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                      />
                    </svg>
                    {errors.subject}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="message"
                  className="mb-1 block text-xs font-semibold text-slate-700"
                >
                  <div className="flex items-center gap-1.5">
                    <svg
                      className="h-3.5 w-3.5 text-slate-500"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"
                      />
                    </svg>
                    <AutoT i18nKey="support.form.message" />
                  </div>
                </label>
                <textarea
                  id="message"
                  name="message"
                  value={formData.message}
                  onChange={handleChange}
                  required
                  rows={5}
                  placeholder={messagePlaceholder}
                  className={`${formInputClass(!!errors.message)} min-h-[100px] resize-y`}
                />
                <div className="mt-1 flex items-center justify-between">
                  {errors.message && (
                    <p className="flex items-center gap-1 text-xs text-red-600">
                      <svg
                        className="h-3 w-3"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                        />
                      </svg>
                      {errors.message}
                    </p>
                  )}
                  <p
                    className={`ml-auto text-xs ${messageLength > maxMessageLength * 0.9 ? 'text-orange-600' : 'text-slate-500'}`}
                  >
                    {messageLength} / {maxMessageLength} characters
                  </p>
                </div>
              </div>

              {errors.submit && (
                <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3">
                  <svg
                    className="mt-0.5 h-4 w-4 flex-shrink-0 text-red-600"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                    />
                  </svg>
                  <p className="text-xs text-red-700">{errors.submit}</p>
                </div>
              )}

              <div className="flex flex-col gap-3 pt-2">
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className={`flex w-full transform items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-blue-600 px-6 py-3 text-sm font-bold text-white shadow-lg transition-all duration-200 hover:scale-[1.01] hover:from-indigo-700 hover:to-blue-700 hover:shadow-xl active:scale-[0.99] disabled:transform-none disabled:cursor-not-allowed disabled:opacity-50 ${
                    isSubmitting ? 'cursor-wait' : ''
                  }`}
                >
                  {isSubmitting ? (
                    <>
                      <svg
                        className="h-4 w-4 animate-spin text-white"
                        xmlns="http://www.w3.org/2000/svg"
                        fill="none"
                        viewBox="0 0 24 24"
                      >
                        <circle
                          className="opacity-25"
                          cx="12"
                          cy="12"
                          r="10"
                          stroke="currentColor"
                          strokeWidth="4"
                        ></circle>
                        <path
                          className="opacity-75"
                          fill="currentColor"
                          d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                        ></path>
                      </svg>
                      <AutoT i18nKey="support.form.submitting" />
                    </>
                  ) : (
                    <>
                      <svg
                        className="h-4 w-4"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8"
                        />
                      </svg>
                      <AutoT i18nKey="support.form.submit" />
                    </>
                  )}
                </button>

                <div className="flex items-center justify-between text-xs text-slate-500">
                  <div className="flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full bg-emerald-500" />
                    Live updates on your ticket status
                  </div>
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 font-semibold text-indigo-700 decoration-2 underline-offset-4 hover:underline"
                    onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
                  >
                    Back to top
                    <svg
                      className="h-3.5 w-3.5"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M5 15l7-7 7 7"
                      />
                    </svg>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      </div>
    </WebsitePageShell>
  );
};

export default SupportPage;
