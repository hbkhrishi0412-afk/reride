import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const mockGeocode = jest.fn();
const mockReverseGeocode = jest.fn();
let capturedOnPick: ((lat: number, lng: number) => void) | null = null;

jest.mock('../services/parkingService', () => ({
  ParkingApiError: class extends Error {},
  createSpot: jest.fn(),
  updateSpot: jest.fn(),
  fetchMySpots: jest.fn(),
  uploadParkingPhoto: jest.fn(),
  geocodeAddress: (q: string) => mockGeocode(q),
}));

jest.mock('../utils/reverseGeocode', () => ({
  fetchReverseGeocode: (...args: unknown[]) => mockReverseGeocode(...args),
}));

jest.mock('../components/parking/ParkingMapPicker', () => ({
  __esModule: true,
  default: ({ onPick }: { onPick: (lat: number, lng: number) => void }) => {
    capturedOnPick = onPick;
    return <div data-testid="mock-map-picker" />;
  },
}));

const hit = {
  displayName: 'MG Road, Bengaluru, Karnataka, India',
  city: 'Bengaluru',
  state: 'Karnataka',
  lat: 12.97,
  lon: 77.6,
  district: '',
  placeId: 1,
  type: 'road',
  importance: 0.5,
};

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
      <ParkingListSpot
        currentUser={{ email: 'host@x.in', name: 'Host', mobile: '9876543210' } as never}
        onLogin={() => undefined}
      />
    </MemoryRouter>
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
  expect(screen.getByLabelText('Find your location')).toHaveValue(hit.displayName);
  expect(screen.getByLabelText('City')).toHaveValue('Bengaluru');
});

it('auto-fills the search box and address fields when pinning or moving the pin on the map', async () => {
  const { default: ParkingListSpot } = await import('../components/parking/ParkingListSpot');
  mockGeocode.mockClear();
  mockReverseGeocode
    .mockResolvedValueOnce({
      address: {
        road: 'Rampally Main Road',
        village: 'Rampally',
        city: 'Hyderabad',
        state: 'Telangana',
        postcode: '501301',
      },
      displayName: 'Rampally Main Road, Rampally, Hyderabad, Telangana, 501301, India',
    })
    .mockResolvedValueOnce({
      address: {
        road: '100 Feet Road',
        suburb: 'Madhapur',
        city: 'Hyderabad',
        state: 'Telangana',
        postcode: '500081',
      },
      displayName: '100 Feet Road, Madhapur, Hyderabad, Telangana, 500081, India',
    });

  render(
    <MemoryRouter>
      <ParkingListSpot
        currentUser={{ email: 'host@x.in', name: 'Host', mobile: '9876543210' } as never}
        onLogin={() => undefined}
      />
    </MemoryRouter>
  );

  fireEvent.click(screen.getByRole('button', { name: 'Home / independent house' }));
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Driveway slot' } });
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

  // Drop pin on Rampally
  expect(capturedOnPick).toBeTruthy();
  act(() => {
    capturedOnPick!(17.4552, 78.6409);
  });

  await waitFor(() =>
    expect(screen.getByLabelText('Find your location')).toHaveValue(
      'Rampally Main Road, Rampally, Hyderabad, Telangana, 501301'
    )
  );
  expect(screen.getByLabelText('Full address')).toHaveValue('Rampally Main Road, Rampally');
  expect(screen.getByLabelText('City')).toHaveValue('Hyderabad');
  expect(screen.getByLabelText('Area / locality')).toHaveValue('Rampally');
  expect(screen.getByLabelText('Pincode')).toHaveValue('501301');

  // Drag pin to a new spot — fields and search box should update to the new location
  act(() => {
    capturedOnPick!(17.4483, 78.3915);
  });
  await waitFor(() =>
    expect(screen.getByLabelText('Find your location')).toHaveValue(
      '100 Feet Road, Madhapur, Hyderabad, Telangana, 500081'
    )
  );
  expect(screen.getByLabelText('Full address')).toHaveValue('100 Feet Road, Madhapur');
  expect(screen.getByLabelText('Area / locality')).toHaveValue('Madhapur');
  expect(screen.getByLabelText('Pincode')).toHaveValue('500081');

  // Programmatic fill from the pin must not trigger forward autocomplete searches
  await new Promise(r => setTimeout(r, 450));
  expect(mockGeocode).not.toHaveBeenCalled();
});
