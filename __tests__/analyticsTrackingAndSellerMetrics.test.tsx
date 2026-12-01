import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import type { User, Vehicle } from '../types';

jest.mock('../utils/apiFetch', () => ({
  __esModule: true,
  publicApiFetch: jest.fn(),
}));

jest.mock('../components/dashboard/AnalyticsChart', () => ({
  __esModule: true,
  default: () => <div data-testid="mock-analytics-chart" />,
}));

// eslint-disable-next-line @typescript-eslint/no-var-requires -- load after jest.mock
const { SellerAnalyticsView } = require('../components/seller-dashboard/SellerAnalyticsView');
// eslint-disable-next-line @typescript-eslint/no-var-requires -- load after jest.mock
const { useTrackVehicleView } = require('../hooks/useTrackVehicleView');
// eslint-disable-next-line @typescript-eslint/no-var-requires -- load after jest.mock
const { trackEvent, trackPageView, trackSearch, trackVehicleView } = require('../utils/analytics');
// eslint-disable-next-line @typescript-eslint/no-var-requires -- load after jest.mock
const { publicApiFetch } = require('../utils/apiFetch');

describe('SellerAnalyticsView velocity & conversion metrics', () => {
  it('renders 7-day views, 30-day views, and inquiry conversion rate', async () => {
    const vehicles = [
      {
        id: 1,
        year: 2022,
        make: 'Maruti',
        model: 'Swift',
        views: 80,
        viewsLast7Days: 20,
        viewsLast30Days: 60,
      },
      {
        id: 2,
        year: 2021,
        make: 'Hyundai',
        model: 'i20',
        views: 120,
        viewsLast7Days: 30,
        viewsLast30Days: 90,
      },
    ] as unknown as Vehicle[];

    render(
      <SellerAnalyticsView
        selectedMonth="all"
        onSelectedMonthChange={() => {}}
        monthOptions={[{ value: 'all', label: 'All Time' }]}
        filteredPublishedListings={vehicles}
        analyticsData={{
          totalSalesValue: 500000,
          totalViews: 200,
          totalInquiries: 25,
          chartData: { labels: ['Swift'], datasets: [] },
        }}
        sellerVehicles={vehicles}
      />
    );

    expect(screen.getByText('Views (Last 7 Days)')).toBeInTheDocument();
    expect(screen.getByText('50')).toBeInTheDocument();
    expect(screen.getByText('Views (Last 30 Days)')).toBeInTheDocument();
    expect(screen.getByText('150')).toBeInTheDocument();
    expect(screen.getByText('Inquiry Conversion')).toBeInTheDocument();
    expect(screen.getByText('12.5%')).toBeInTheDocument();
    await screen.findByTestId('mock-analytics-chart');
  });
});

describe('useTrackVehicleView + utils/analytics wiring', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (window as unknown as { gtag?: jest.Mock }).gtag = jest.fn();
  });

  afterEach(() => {
    delete (window as unknown as { gtag?: jest.Mock }).gtag;
  });

  it('forwards trackPageView, trackVehicleView, trackSearch, and trackEvent to gtag', () => {
    trackPageView('/used-cars', 'Used Cars');
    trackVehicleView('42', '2022 Maruti Swift');
    trackSearch('swift pune');
    trackEvent('deal_stage_updated', { stage: 'offer_made', role: 'customer' });

    const gtagMock = (window as unknown as { gtag: jest.Mock }).gtag;
    expect(gtagMock).toHaveBeenCalledWith('event', 'page_view', {
      page_path: '/used-cars',
      page_title: 'Used Cars',
    });
    expect(gtagMock).toHaveBeenCalledWith('event', 'view_item', {
      item_id: '42',
      item_name: '2022 Maruti Swift',
    });
    expect(gtagMock).toHaveBeenCalledWith('event', 'search', { search_term: 'swift pune' });
    expect(gtagMock).toHaveBeenCalledWith('event', 'deal_stage_updated', {
      stage: 'offer_made',
      role: 'customer',
    });
  });

  it('tracks listing view telemetry on successful API view tracking and skips seller self-view', async () => {
    (publicApiFetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({ views: 11 }),
    });

    const vehicle = {
      id: 99,
      year: 2023,
      make: 'Tata',
      model: 'Nexon',
      city: 'Pune',
      price: 950000,
      category: 'four-wheeler',
      sellerEmail: 'seller@example.com',
      viewTrackToken: 'tok_99',
    } as unknown as Vehicle;

    const Probe: React.FC<{ user: User | null }> = ({ user }) => {
      useTrackVehicleView(vehicle, { currentUser: user });
      return null;
    };

    const sellerUser = { email: 'seller@example.com' } as User;
    const { unmount } = render(<Probe user={sellerUser} />);
    expect(publicApiFetch).not.toHaveBeenCalled();
    unmount();

    const buyerUser = { email: 'buyer@example.com' } as User;
    render(<Probe user={buyerUser} />);

    await waitFor(() => {
      const gtagMock = (window as unknown as { gtag: jest.Mock }).gtag;
      expect(gtagMock).toHaveBeenCalledWith('event', 'view_item', {
        item_id: '99',
        item_name: '2023 Tata Nexon',
      });
      expect(gtagMock).toHaveBeenCalledWith('event', 'listing_viewed', {
        vehicle_id: 99,
        category: 'four-wheeler',
        city: 'Pune',
        price: 950000,
      });
    });
  });
});
