import fs from 'node:fs';
import path from 'node:path';
import { VehicleCategory } from '../vehicle-category.js';
import type { Vehicle } from '../types.js';
import { View } from '../types.js';
import { computePageSeoMeta } from '../utils/pageSeoMeta.js';
import {
  buildVehicleDetailJsonLd,
  organizationJsonLd,
  vehicleJsonLd,
} from '../utils/vehicleJsonLd.js';

const vehicle = {
  id: 42,
  make: 'Hyundai',
  model: 'Creta',
  year: 2021,
  price: 950000,
  mileage: 28000,
  city: 'Pune',
  category: VehicleCategory.FOUR_WHEELER,
  status: 'published',
  fuelType: 'Petrol',
  transmission: 'Manual',
  color: 'White',
  noOfOwners: 1,
  images: ['https://cdn.example.com/creta.jpg'],
} as Vehicle;

describe('vehicleJsonLd', () => {
  it('builds Organization schema', () => {
    const org = organizationJsonLd();
    expect(org['@type']).toBe('Organization');
    expect(org.name).toBe('ReRide');
  });

  it('builds Car schema with UsedCondition, InStock, and vehicle specs', () => {
    const schema = vehicleJsonLd(vehicle, vehicle.images![0]);
    expect(schema['@type']).toBe('Car');
    expect(schema.offers).toMatchObject({
      priceCurrency: 'INR',
      price: 950000,
      availability: 'https://schema.org/InStock',
      itemCondition: 'https://schema.org/UsedCondition',
    });
    expect(schema.fuelType).toBe('Petrol');
    expect(schema.vehicleTransmission).toBe('Manual');
    expect(schema.color).toBe('White');
    expect(schema.numberOfPreviousOwners).toBe(1);
    expect(String(schema.url)).toContain('/vehicle/42');
  });

  it('maps two-wheelers to Motorcycle, other categories to Vehicle, and sold listings to SoldOut', () => {
    const bike = {
      ...vehicle,
      id: 43,
      make: 'Royal Enfield',
      model: 'Classic 350',
      category: VehicleCategory.TWO_WHEELER,
      status: 'sold',
      noOfOwners: 0,
      fuelType: '',
      transmission: '',
      color: '',
      mileage: undefined,
      price: undefined,
    } as unknown as Vehicle;
    const bikeSchema = vehicleJsonLd(bike, 'data:image/png;base64,abc');
    expect(bikeSchema['@type']).toBe('Motorcycle');
    expect(bikeSchema.image).toBeUndefined();
    expect(bikeSchema.offers).toBeUndefined();
    expect(bikeSchema.mileageFromOdometer).toBeUndefined();
    expect(bikeSchema.numberOfPreviousOwners).toBeUndefined();

    const soldCommercial = {
      ...vehicle,
      id: 44,
      category: VehicleCategory.COMMERCIAL,
      status: 'sold',
    } as Vehicle;
    const commercialSchema = vehicleJsonLd(soldCommercial, undefined);
    expect(commercialSchema['@type']).toBe('Vehicle');
    expect(commercialSchema.offers).toMatchObject({
      availability: 'https://schema.org/SoldOut',
    });
  });

  it('returns org + car for detail pages', () => {
    const schemas = buildVehicleDetailJsonLd(vehicle, vehicle.images![0]);
    expect(schemas).toHaveLength(2);
    expect(schemas[1]['@type']).toBe('Car');
  });
});

describe('computePageSeoMeta & VDP duplicate check', () => {
  it('includes JSON-LD on vehicle detail view', () => {
    const meta = computePageSeoMeta({
      view: View.DETAIL,
      pathname: '/vehicle/42',
      selectedVehicle: vehicle,
      selectedCity: 'Pune',
    });
    expect(meta.path).toBe('/vehicle/42');
    expect(meta.jsonLd).toHaveLength(2);
    expect(meta.type).toBe('article');
    expect(meta.title).toContain('Hyundai');
  });

  it('includes Organization JSON-LD on home', () => {
    const meta = computePageSeoMeta({
      view: View.HOME,
      pathname: '/',
      selectedVehicle: null,
      selectedCity: null,
    });
    expect(meta.jsonLd?.[0]['@type']).toBe('Organization');
  });

  it('does not mount duplicate VehicleJsonLd inside VehicleDetail.tsx', () => {
    const src = fs.readFileSync(
      path.resolve(__dirname, '..', 'components', 'VehicleDetail.tsx'),
      'utf8'
    );
    expect(src).not.toContain('VehicleJsonLd');
  });
});
