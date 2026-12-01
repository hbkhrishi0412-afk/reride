import { areasFor } from '../utils/parkingAreas';

describe('parking area list', () => {
  it('covers Hyderabad and Secunderabad, ignoring case and spaces', () => {
    expect(areasFor(' hyderabad ')).toEqual(expect.arrayContaining(['Banjara Hills', 'Panjagutta', 'Gachibowli']));
    expect(areasFor('SECUNDERABAD')).toEqual(expect.arrayContaining(['Paradise Circle', 'Secunderabad Cantonment']));
  });

  it('returns nothing for cities without a fixed list (free-text area)', () => {
    expect(areasFor('Bengaluru')).toEqual([]);
  });
});
