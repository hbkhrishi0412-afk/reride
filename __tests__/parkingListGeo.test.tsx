import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const mockGeocode = jest.fn();
jest.mock('../services/parkingService', () => ({
  ParkingApiError: class extends Error {},
  createSpot: jest.fn(),
  updateSpot: jest.fn(),
  fetchMySpots: jest.fn(),
  uploadParkingPhoto: jest.fn(),
  geocodeAddress: (q: string) => mockGeocode(q),
}));

const hit = { displayName: 'MG Road, Bengaluru, Karnataka, India', city: 'Bengaluru', state: 'Karnataka', lat: 12.97, lon: 77.6, district: '', placeId: 1, type: 'road', importance: 0.5 };

it('survives signing in while the page is open (hook order stays stable)', async () => {
  const { default: ParkingListSpot } = await import('../components/parking/ParkingListSpot');
  const ui = (user: object | null) => (
    <MemoryRouter>
      <ParkingListSpot currentUser={user as never} onLogin={() => undefined} />
    </MemoryRouter>
  );
  const { rerender } = render(ui(null));
  expect(screen.getByText(/sign in to list your spot/i)).toBeTruthy();
  rerender(ui({ email: 'host@x.in', name: 'Host' }));
  expect(screen.getByText('What kind of spot is it?')).toBeTruthy();
});

it('suggests places while typing and fills the address when one is picked', async () => {
  // Dynamic import so the mock above is registered first (this transform does not hoist jest.mock).
  const { default: ParkingListSpot } = await import('../components/parking/ParkingListSpot');
  mockGeocode.mockResolvedValue([hit]);
  render(
    <MemoryRouter>
      <ParkingListSpot currentUser={{ email: 'host@x.in', name: 'Host', mobile: '9876543210' } as never} onLogin={() => undefined} />
    </MemoryRouter>,
  );

  fireEvent.click(screen.getByRole('button', { name: 'Home / independent house' }));
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Covered slot' } });
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

  // Typing alone (no Enter, no Search click) should bring up suggestions.
  fireEvent.change(screen.getByLabelText('Find your location'), { target: { value: 'MG Road' } });
  const option = await screen.findByRole('button', { name: hit.displayName }, { timeout: 2000 });
  expect(mockGeocode).toHaveBeenCalledWith('MG Road');

  fireEvent.click(option);
  expect(screen.queryByRole('button', { name: hit.displayName })).toBeNull();
  await waitFor(() => expect(screen.getByLabelText('Full address')).toHaveValue(hit.displayName));
  expect(screen.getByLabelText('City')).toHaveValue('Bengaluru');
});
