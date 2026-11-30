import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MobileSupportPage } from '../components/MobileSupportPage';
import { DealRoomSection } from '../components/chat/DealRoomSection';
import { ToastProvider, useToast } from '../contexts/ToastContext';
import { supportEmail } from '../constants/legalContact';
import type { Conversation, DealLead, User } from '../types';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: { defaultValue?: string }) => opts?.defaultValue ?? key,
  }),
}));

jest.mock('../hooks/useAutoT', () => ({
  useAutoT: (key: string) => key,
}));

jest.mock('../components/AutoT', () => ({
  __esModule: true,
  default: ({ i18nKey }: { i18nKey: string }) => <span>{i18nKey}</span>,
}));

describe('MobileSupportPage', () => {
  it('displays the canonical support email and surfaces submit failures', async () => {
    const onSubmitTicket = jest.fn().mockRejectedValue(new Error('Network down'));
    render(
      <MobileSupportPage
        currentUser={{
          id: 'u1',
          name: 'Ada',
          email: 'ada@example.com',
          role: 'customer',
          mobile: '9876543210',
          location: 'Mumbai',
          status: 'active',
          createdAt: '2026-01-01',
        }}
        onSubmitTicket={onSubmitTicket}
      />,
    );

    const link = screen.getByRole('link', { name: supportEmail });
    expect(link).toHaveAttribute('href', `mailto:${supportEmail}`);
    expect(screen.queryByText('support@reride.app')).not.toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText('support.form.subjectPlaceholder'), {
      target: { value: 'Listing help' },
    });
    fireEvent.change(screen.getByPlaceholderText('support.mobile.form.messagePlaceholder'), {
      target: { value: 'Need help updating photos' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'support.mobile.form.submit' }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument();
    });
  });
});

describe('DealRoomSection', () => {
  it('wires ToastProvider addToast as onNotify into DealTimelinePanel instead of window.alert', async () => {
    const alertSpy = jest.spyOn(window, 'alert').mockImplementation(() => {});
    const ToastSpy: React.FC = () => {
      const { toasts } = useToast();
      return <div data-testid="toast-count">{toasts.map((x) => x.message).join(',')}</div>;
    };

    const user: User = {
      id: 'u1',
      name: 'Ada',
      email: 'ada@example.com',
      role: 'customer',
      mobile: '9876543210',
      location: 'Mumbai',
      status: 'active',
      createdAt: '2026-01-01',
    };
    const conversation = {
      id: 'conv_1',
      vehicleId: 101,
      customerId: 'ada@example.com',
      sellerId: 'dealer@example.com',
      messages: [],
    } as unknown as Conversation;
    const lead = {
      id: 'deal_1',
      vehicleId: 101,
      currentStage: 'chat_accepted',
      chatStatus: 'accepted',
      metadata: {},
    } as unknown as DealLead;

    render(
      <ToastProvider>
        <DealRoomSection
          conversation={conversation}
          dealLead={lead}
          dealLeadLoading={false}
          dealPanelOpen
          onTogglePanel={() => {}}
          onDealLeadUpdated={() => {}}
          currentUserRole="customer"
          currentUser={user}
          onSendPipelineMessage={() => {}}
        />
        <ToastSpy />
      </ToastProvider>,
    );

    fireEvent.change(screen.getByLabelText('Offer amount in rupees'), {
      target: { value: '450000' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Make Offer' }));

    await waitFor(() => {
      expect(screen.getByTestId('toast-count').textContent?.trim().length).toBeGreaterThan(0);
    });
    expect(alertSpy).not.toHaveBeenCalled();
    alertSpy.mockRestore();
  });
});
