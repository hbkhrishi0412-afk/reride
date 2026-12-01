import fs from 'node:fs';
import path from 'node:path';
import hi from '../lib/locales/hi';
import ta from '../lib/locales/ta';
import te from '../lib/locales/te';
import { estimateSellCarFairRange, parseKilometerRangeMidpoint } from '../utils/vehiclePricing';

describe('Sell-car instant fair-price guidance', () => {
  it('parses kilometer range strings into sensible numeric midpoints', () => {
    expect(parseKilometerRangeMidpoint('10,000 - 20,000 km')).toBe(15000);
    expect(parseKilometerRangeMidpoint('0 - 10,000 km')).toBe(5000);
    expect(parseKilometerRangeMidpoint('1,50,000+ km')).toBe(165000);
    expect(parseKilometerRangeMidpoint(42000)).toBe(42000);
    expect(parseKilometerRangeMidpoint('')).toBe(35000);
  });

  it('computes a rounded market range when make, model, and year are provided', () => {
    const range = estimateSellCarFairRange({
      make: 'Hyundai',
      model: 'Creta',
      year: '2021',
      kilometers: '20,000 - 30,000 km',
    });
    expect(range).not.toBeNull();
    expect(range!.low).toBeLessThan(range!.mid);
    expect(range!.mid).toBeLessThan(range!.high);
    expect(range!.mid % 1000).toBe(0);

    expect(estimateSellCarFairRange({ make: '', model: 'Creta', year: '2021' })).toBeNull();
    expect(
      estimateSellCarFairRange({ make: 'UnknownMake', model: 'Unknown', year: '2021' })
    ).toBeNull();
  });
});

describe('Locale consistency (hi, ta, te vs en)', () => {
  it('has zero obsolete keys and includes repaired core navigation, inbox, auth & location keys', () => {
    const libDir = path.resolve(__dirname, '..', 'lib');
    const enSources = [
      fs.readFileSync(path.join(libDir, 'i18n.ts'), 'utf8'),
      fs.readFileSync(path.join(libDir, 'toastStrings.ts'), 'utf8'),
    ].join('\n');
    const enKeys = new Set([...enSources.matchAll(/^\s*'([^']+)'\s*:/gm)].map(m => m[1]));

    const requiredCoreKeys = [
      'nav.howDealsWork',
      'nav.myDeals',
      'nav.menuExplore',
      'nav.menuAccount',
      'nav.menuHelp',
      'nav.menuGuestPrompt',
      'nav.roleSeller',
      'nav.roleCustomer',
      'nav.viewProfile',
      'mobileInbox.title',
      'mobileInbox.unreadLine',
      'locationModal.selectedPreview',
      'auth.error.mustAcceptTerms',
      'auth.signInValue',
      'help.title',
      'compare.clearAll',
    ];

    for (const locale of [hi, ta, te]) {
      const stale = Object.keys(locale).filter(k => !enKeys.has(k));
      expect(stale).toEqual([]);
      for (const k of requiredCoreKeys) {
        expect(typeof locale[k]).toBe('string');
        expect(locale[k].trim().length).toBeGreaterThan(0);
      }
      expect(locale['locationModal.error.deniedApp']).not.toContain('Location access was denied');
    }
  });
});
