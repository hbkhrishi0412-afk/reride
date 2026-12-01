import { areasFor, serviceCityFor } from '../utils/parkingAreas';

describe('parking area list', () => {
  it('covers Hyderabad and Secunderabad, ignoring case and spaces', () => {
    expect(areasFor(' hyderabad ')).toEqual(
      expect.arrayContaining(['Banjara Hills', 'Panjagutta', 'Gachibowli'])
    );
    expect(areasFor('SECUNDERABAD')).toEqual(
      expect.arrayContaining(['Paradise Circle', 'Secunderabad Cantonment'])
    );
  });

  it('normalizes Greater Hyderabad metro districts to Hyderabad', () => {
    expect(serviceCityFor('Medchal–Malkajgiri')).toBe('Hyderabad');
    expect(serviceCityFor('Medchal-Malkajgiri')).toBe('Hyderabad');
    expect(serviceCityFor('Rangareddy')).toBe('Hyderabad');
    expect(serviceCityFor('Bengaluru')).toBeUndefined();
  });

  it('is sorted A to Z', () => {
    const list = areasFor('Hyderabad');
    expect(list).toEqual([...list].sort((a, b) => a.localeCompare(b)));
    expect(list[0]).toBe('Abids');
  });

  it('returns nothing for cities without a fixed list (free-text area)', () => {
    expect(areasFor('Bengaluru')).toEqual([]);
  });
});
