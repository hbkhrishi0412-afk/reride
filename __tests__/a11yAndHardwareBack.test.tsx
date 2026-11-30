import React from 'react';
import { render, screen } from '@testing-library/react';
import MobileBottomNav from '../components/MobileBottomNav';
import HelpCenterPage from '../components/HelpCenterPage';
import PaymentRequestModal from '../components/PaymentRequestModal';
import { MobileSortSheet } from '../components/MobileSortSheet';
import {
  pushHardwareBackHandler,
  setHardwareBackHandler,
  tryHardwareBack,
} from '../utils/hardwareBackRegistry';
import { View as ViewEnum, type User } from '../types';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: { defaultValue?: string }) => opts?.defaultValue ?? key,
    i18n: { language: 'en' },
  }),
}));

jest.mock('../utils/haptics', () => ({
  triggerSelectionHaptic: jest.fn(),
}));

jest.mock('../services/razorpayPlanPayment', () => ({
  isRazorpayConfiguredInClient: () => false,
  openRazorpayPlanCheckout: jest.fn(),
}));

describe('WCAG AA accessibility & MobileBottomNav badge', () => {
  it('shows unread inbox badge for customers and preserves focus-visible ring', () => {
    const customer = {
      id: 'c1',
      name: 'Customer',
      email: 'cust@example.com',
      role: 'customer',
      mobile: '9876543210',
      location: 'Pune',
      status: 'active',
      createdAt: '2026-01-01',
    } as User;

    render(
      <MobileBottomNav
        currentView={ViewEnum.HOME}
        onNavigate={() => {}}
        currentUser={customer}
        inboxCount={4}
      />,
    );

    const dealsButton = screen.getByRole('button', { name: 'Deals, 4 unread' });
    expect(dealsButton).toBeInTheDocument();
    expect(dealsButton).toHaveTextContent('4');
    expect(dealsButton.className).toContain('focus-visible:ring-2');
    expect(dealsButton.className).not.toContain('focus-visible:outline-none');
  });

  it('associates PaymentRequestModal form labels with their inputs via htmlFor/id', () => {
    render(
      <PaymentRequestModal
        isOpen
        onClose={() => {}}
        planId="pro"
        amount={999}
        sellerEmail="seller@example.com"
        onRequestSubmitted={() => {}}
      />,
    );

    expect(screen.getByLabelText('Payment Method').tagName).toBe('SELECT');
    expect(screen.getByLabelText('Transaction ID / Reference Number *').tagName).toBe('INPUT');
    expect(screen.getByLabelText('Payment Proof (Optional)').tagName).toBe('TEXTAREA');
  });

  it('renders HelpCenterPage search input with accessible label and focus ring', () => {
    render(<HelpCenterPage faqItems={[]} />);
    const input = screen.getByRole('searchbox', { name: 'Search help articles…' });
    expect(input.className).toContain('focus:ring-2');
  });
});

describe('Hardware back LIFO overlay handling', () => {
  afterEach(() => {
    setHardwareBackHandler(null);
  });

  it('dismisses LIFO overlay handlers before falling back to base handler', () => {
    const baseHandler = jest.fn(() => true);
    const firstOverlay = jest.fn(() => true);
    const secondOverlay = jest.fn(() => true);

    setHardwareBackHandler(baseHandler);
    const popFirst = pushHardwareBackHandler(firstOverlay);
    const popSecond = pushHardwareBackHandler(secondOverlay);

    expect(tryHardwareBack()).toBe(true);
    expect(secondOverlay).toHaveBeenCalledTimes(1);
    expect(firstOverlay).not.toHaveBeenCalled();
    expect(baseHandler).not.toHaveBeenCalled();

    popSecond();
    expect(tryHardwareBack()).toBe(true);
    expect(firstOverlay).toHaveBeenCalledTimes(1);
    expect(baseHandler).not.toHaveBeenCalled();

    popFirst();
    expect(tryHardwareBack()).toBe(true);
    expect(baseHandler).toHaveBeenCalledTimes(1);
  });

  it('closes open MobileSortSheet on tryHardwareBack', () => {
    const onClose = jest.fn();
    render(
      <MobileSortSheet
        isOpen
        onClose={onClose}
        sortOrder="newest"
        onSortChange={() => {}}
        options={{ newest: 'Newest' }}
        t={((k: string) => k) as never}
      />,
    );

    expect(tryHardwareBack()).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
