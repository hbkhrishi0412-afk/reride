import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { HomeParkingSection } from '../components/home/HomeParkingSection';
import { HomeServicesHero } from '../components/home/HomeServicesHero';
import { PARKING_SERVICE_CITIES } from '../utils/parkingAreas';

const LocationProbe: React.FC = () => {
  const { pathname, search } = useLocation();
  return <div data-testid="loc">{`${pathname}${search}`}</div>;
};

describe('Home Parking showcase', () => {
  it('shows RC transfer, parking and car service and routes each one', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <HomeServicesHero />
        <LocationProbe />
      </MemoryRouter>
    );

    expect(screen.getByText(/RC transfer, parking and car service/i)).toBeTruthy();
    expect(screen.getByText('RC transfer')).toBeTruthy();
    expect(screen.getByText('Tracked in every deal room.')).toBeTruthy();
    expect(screen.getByText('Parking')).toBeTruthy();
    expect(screen.getByText('Car service')).toBeTruthy();
    expect(screen.getByText(new RegExp(PARKING_SERVICE_CITIES.join(' & ')))).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'See RC transfer' }));
    expect(screen.getByTestId('loc').textContent).toBe('/used-cars');

    fireEvent.click(screen.getByRole('button', { name: 'Find parking' }));
    expect(screen.getByTestId('loc').textContent).toBe('/parking');

    fireEvent.click(screen.getByRole('button', { name: 'List your spot' }));
    expect(screen.getByTestId('loc').textContent).toBe('/parking/list');

    fireEvent.click(screen.getByRole('button', { name: 'Book car service' }));
    expect(screen.getByTestId('loc').textContent).toBe('/car-services');
  });

  it('compact mobile uses the same RC transfer card copy as website', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <HomeServicesHero compact />
      </MemoryRouter>
    );

    expect(screen.getByText('Tracked in every deal room.')).toBeTruthy();
    expect(screen.queryByText('Official ownership transfer')).toBeNull();
    expect(screen.getByRole('button', { name: 'See RC transfer' })).toBeTruthy();
  });

  it('renders HomeParkingSection with city & mode quick-search links', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <HomeParkingSection />
        <LocationProbe />
      </MemoryRouter>
    );

    fireEvent.click(
      screen.getByRole('button', { name: `Parking in ${PARKING_SERVICE_CITIES[0]}` })
    );
    expect(screen.getByTestId('loc').textContent).toBe(
      `/parking?city=${encodeURIComponent(PARKING_SERVICE_CITIES[0])}`
    );

    fireEvent.click(screen.getByRole('button', { name: 'Monthly parking' }));
    expect(screen.getByTestId('loc').textContent).toBe('/parking?mode=monthly');

    fireEvent.click(screen.getByRole('button', { name: 'My parking' }));
    expect(screen.getByTestId('loc').textContent).toBe('/parking/my');
  });
});
