import React from 'react';
import { render, waitFor } from '@testing-library/react';
import { HelmetProvider } from 'react-helmet-async';
import { VehicleJsonLd } from '../components/VehicleJsonLd';
import SEO from '../components/SEO';
import { VehicleCategory } from '../vehicle-category';

const vehicle = {
  id: 7,
  make: 'Tata',
  model: 'Nexon',
  year: 2022,
  price: 800000,
  mileage: 15000,
  category: VehicleCategory.FOUR_WHEELER,
  images: ['https://cdn.example.com/nexon.jpg'],
} as const;

describe('VehicleJsonLd & SEO tags', () => {
  it('renders application/ld+json scripts', () => {
    render(
      <HelmetProvider>
        <VehicleJsonLd vehicle={vehicle as never} />
      </HelmetProvider>
    );
    const scripts = document.querySelectorAll('script[type="application/ld+json"]');
    expect(scripts.length).toBeGreaterThanOrEqual(1);
    const parsed = JSON.parse(scripts[0].textContent || '{}');
    expect(parsed['@type']).toBe('Organization');
  });

  it('renders og:locale and selects summary vs summary_large_image for twitter:card', async () => {
    const { rerender } = render(
      <HelmetProvider>
        <SEO title="Home" path="/" />
      </HelmetProvider>
    );
    await waitFor(() => {
      expect(document.querySelector('meta[property="og:locale"]')?.getAttribute('content')).toBe(
        'en_IN'
      );
      expect(document.querySelector('meta[name="twitter:card"]')?.getAttribute('content')).toBe(
        'summary'
      );
    });

    rerender(
      <HelmetProvider>
        <SEO title="Creta" path="/vehicle/42" image="https://cdn.example.com/creta.jpg" />
      </HelmetProvider>
    );
    await waitFor(() => {
      expect(document.querySelector('meta[name="twitter:card"]')?.getAttribute('content')).toBe(
        'summary_large_image'
      );
    });
  });
});
