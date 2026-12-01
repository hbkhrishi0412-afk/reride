import React from 'react';
import { configure, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

// Quote and map fetches are async; the 1s default flakes on slow CI runners.
configure({ asyncUtilTimeout: 5000 });

const mockSpot = {
  id: '11111111-1111-4111-8111-111111111111',
  title: 'Covered slot near Metro',
  description: '',
  spotType: 'society',
  vehicleTypes: ['car'],
  locality: 'Banjara Hills',
  city: 'Hyderabad',
  lat: null,
  lng: null,
  photos: [],
  amenities: ['covered'],
  hourlyPrice: 40,
  monthlyPrice: 2500,
  availDays: [0, 1, 2, 3, 4, 5, 6],
  availStartMin: 0,
  availEndMin: 1440,
  verified: true,
  ratingAvg: 4.5,
  ratingCount: 2,
  quote: null,
};
const mockSearch = jest.fn(async (_filters: object) => ({ spots: [mockSpot] }));
jest.mock('../services/parkingService', () => ({
  ParkingApiError: class extends Error {},
  geocodeAddress: async () => [],
  searchSpots: (filters: object) => mockSearch(filters),
  getSpot: async () => ({ spot: mockSpot, busy: [], reviews: [] }),
  getQuote: async () => ({ available: true }),
  fetchMyBookings: async () => ({ bookings: [] }),
}));

const at = async (path: string, user: object | null = null) => {
  const { default: ParkingHub } = await import('../components/parking/ParkingHub');
  return render(
    <MemoryRouter initialEntries={[path]}>
      <ParkingHub currentUser={user as never} onNavigate={() => undefined} />
    </MemoryRouter>
  );
};

describe('ParkingHub routes', () => {
  it('shows search results on /parking', async () => {
    await at('/parking?city=Hyderabad');
    expect(await screen.findByText('Covered slot near Metro')).toBeTruthy();
  });

  it('applies the vehicle and booking-type toggles without pressing Search', async () => {
    await at('/parking');
    fireEvent.click(screen.getByRole('button', { name: /bike/i }));
    await waitFor(() =>
      expect(mockSearch).toHaveBeenLastCalledWith(expect.objectContaining({ vehicle: 'bike' }))
    );
    fireEvent.click(screen.getByRole('button', { name: 'By the month' }));
    await waitFor(() =>
      expect(mockSearch).toHaveBeenLastCalledWith(
        expect.objectContaining({ vehicle: 'bike', mode: 'monthly' })
      )
    );
  });

  it('sends the typed area to the search as q', async () => {
    await at('/parking?city=Hyderabad');
    fireEvent.change(screen.getByLabelText(/area/i), { target: { value: 'Banjara' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    await waitFor(() =>
      expect(mockSearch).toHaveBeenLastCalledWith(
        expect.objectContaining({ city: 'Hyderabad', q: 'Banjara' })
      )
    );
  });

  it('shows the booking panel with a live total on a spot page', async () => {
    await at(
      `/parking/spot/${mockSpot.id}?mode=hourly&date=${new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10)}&time=600&endDate=${new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10)}&endTime=720`
    );
    expect(await screen.findByRole('heading', { name: 'Covered slot near Metro' })).toBeTruthy();
    expect(
      screen.getByRole('link', { name: /view area on google maps/i }).getAttribute('href')
    ).toContain('query=Banjara');
    expect(screen.getByRole('button', { name: /sign in to book/i })).toBeTruthy();
    expect(await screen.findByText('₹80')).toBeTruthy();
  });

  it('keeps the vehicle toggle when clearing dates', async () => {
    await at(
      `/parking?vehicle=bike&mode=hourly&date=${new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10)}&time=600&endDate=${new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10)}&endTime=720`
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Clear dates' }));
    await waitFor(() =>
      expect(mockSearch).toHaveBeenLastCalledWith(expect.objectContaining({ vehicle: 'bike' }))
    );
  });

  it('filters results by amenity and clears the filter', async () => {
    await at('/parking?city=Hyderabad');
    expect(await screen.findByText('Covered slot near Metro')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'EV charging' }));
    expect(screen.queryByText('Covered slot near Metro')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(await screen.findByText('Covered slot near Metro')).toBeTruthy();
  });

  it('shows the map when Map view is selected even with zero matching spots', async () => {
    mockSearch.mockResolvedValueOnce({ spots: [] });
    await at('/parking?city=Hyderabad');
    expect(await screen.findByText('No spots match yet')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^map$/i }));
    expect(screen.getByLabelText('Parking spots on a map')).toBeTruthy();
    expect(screen.getByText('No spots match yet')).toBeTruthy();
  });

  it('gates listing and dashboard behind sign-in', async () => {
    await at('/parking/list');
    expect(screen.getByText(/sign in to list your spot/i)).toBeTruthy();
    await at('/parking/my');
    await waitFor(() => expect(screen.getByText(/sign in to see your parking/i)).toBeTruthy());
  });

  it('handles Android hardware back from sub-routes and stashes post-login return path', async () => {
    const { act } = await import('@testing-library/react');
    const { tryHardwareBack } = await import('../utils/hardwareBackRegistry');
    await at(`/parking/spot/${mockSpot.id}`);
    expect(await screen.findByRole('heading', { name: 'Covered slot near Metro' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /sign in to book/i }));
    expect(sessionStorage.getItem('reride.postLoginPath')).toContain(
      `/parking/spot/${mockSpot.id}`
    );

    let handled = false;
    act(() => {
      handled = tryHardwareBack();
    });
    expect(handled).toBe(true);
    expect(await screen.findByRole('form', { name: /search parking/i })).toBeTruthy();
  });
});
