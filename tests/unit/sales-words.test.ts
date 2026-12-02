import { describe, expect, it } from 'vitest';
import type { Sale, StoreRow } from '@/lib/domain/sales';
import {
  aboutWords, capital, familyWords, foodsCount, knowWords, offlineLine, onSaleLine, priceText, priceWords, SALES_COPY,
  salesLine, savesWords, searchLabel, searchNoteFor, showAll, staleLine, storeLine,
} from '@/lib/sales/words';

const row = (o: Partial<StoreRow> = {}): StoreRow => ({
  food: 'chicken thighs', upc: '0020000000101', name: 'Chicken thighs', sizeText: '1 lb',
  size: null, soldBy: 'WEIGHT', regularCents: 299, promoCents: 199, seenOn: '2026-12-02', history: [299, 299, 279, 299], ...o,
});
const sale = (o: Partial<Sale> = {}, r: Partial<StoreRow> = {}): Sale => ({
  food: r.food ?? 'chicken thighs', row: row(r), saleCents: 199, usualCents: 299, offCents: 100, thin: false, weeks: 4, kindMiss: false, ...o,
});

describe('SALES_COPY', () => {
  it('holds the fixed sentences', () => {
    expect(SALES_COPY.title).toBe('On sale this week');
    expect(SALES_COPY.rule).toBe('Only real sales: at least 10% under what it usually costs at your store. Tags that are there every week don’t count.');
    expect(SALES_COPY.thin).toBe('We haven’t seen this price at your store before, so it’s compared with the store’s regular price.');
    expect(SALES_COPY.thisWeek).toBe('This week');
    expect(SALES_COPY.lastChecked).toBe('Last checked');
    expect(SALES_COPY.noDinners).toBe('None of your saved dinners use these. Tap a food to search with it.');
    expect(SALES_COPY.foods).toBe('What’s on sale');
    expect(SALES_COPY.loadFailed).toBe('We couldn’t load the sales. Try again.');
    expect(SALES_COPY.byPound).toBe('sold by the pound');
  });
  it('never sounds like an allergy guarantee', () => {
    const bad = Object.values(SALES_COPY).filter((v) => /\bsafe\b|nut-free|allergen-free|free of|no allergens/i.test(v));
    expect(bad).toEqual([]);
  });
  it('uses curly apostrophes only', () => {
    expect(Object.values(SALES_COPY).filter((v) => v.includes("'"))).toEqual([]);
  });
});

describe('aboutWords', () => {
  it.each([[450, 'Saves about $5'], [449, 'Saves about $4'], [100, 'Saves about $1'], [98, 'Saves about $1'], [97, 'Saves about 95¢'],
    [77, 'Saves about 75¢'], [50, 'Saves about 50¢'], [1234, 'Saves about $12']])('%i → %s', (c, s) => expect(aboutWords(c)).toBe(s));
  it.each([49, 48, 20, 0, -10])('%i → nothing', (c) => expect(aboutWords(c)).toBeNull());
});

describe('priceText and priceWords', () => {
  it('writes dollars and cents', () => {
    expect(priceText(199)).toBe('$1.99');
    expect(priceText(300)).toBe('$3.00');
    expect(priceText(5)).toBe('$0.05');
    expect(priceText(1299)).toBe('$12.99');
  });
  it('by the pound', () => expect(priceWords(sale())).toEqual({ now: '$1.99', usual: '$2.99', per: 'a lb' }));
  it('each', () => {
    const s = sale({}, { soldBy: 'UNIT', sizeText: '1 ct', size: { amount: 1, kind: 'count', base: 'each' } });
    expect(priceWords(s)).toEqual({ now: '$1.99', usual: '$2.99', per: 'each' });
  });
  it('a package says nothing more', () => {
    const s = sale({ saleCents: 300, usualCents: 449 }, { soldBy: 'UNIT', sizeText: '16 oz', size: { amount: 453.6, kind: 'mass', base: 'g' } });
    expect(priceWords(s)).toEqual({ now: '$3.00', usual: '$4.49', per: null });
  });
  it('a pack of six is not "each"', () => {
    const s = sale({}, { soldBy: 'UNIT', sizeText: '6 ct', size: { amount: 6, kind: 'count', base: 'each' } });
    expect(priceWords(s).per).toBeNull();
  });
  it('an unparsed size is not "each"', () => {
    expect(priceWords(sale({}, { soldBy: 'UNIT', sizeText: '', size: null })).per).toBeNull();
  });
});

describe('knowWords', () => {
  it('full history', () => expect(knowWords(sale({ weeks: 6 }))).toBe('Usual price is the middle of what it cost over the last 6 weeks at your store.'));
  it('thin, a few weeks: still the middle of the weeks watched', () =>
    expect(knowWords(sale({ thin: true, weeks: 3 }))).toBe('Usual price is the middle of what it cost over the last 3 weeks at your store.'));
  it('thin, one week: what it cost the last time we saw it', () =>
    expect(knowWords(sale({ thin: true, weeks: 1 }))).toBe('Usual price is what it cost the last time we saw it at your store.'));
  it('the first week', () =>
    expect(knowWords(sale({ thin: true, weeks: 0 }))).toBe('This is the first week we’ve watched this, so for now it’s compared with today’s regular price.'));
});

describe('familyWords', () => {
  it('pounds, with a saving', () =>
    expect(familyWords({ cents: 240, amount: 2.4, weight: true })).toEqual({ strong: 'Saves about $2', rest: '2.4 lb for your family' }));
  it('whole pounds drop the .0', () => expect(familyWords({ cents: 300, amount: 3, weight: true }).rest).toBe('3 lb for your family'));
  it('pounds round to one decimal', () => expect(familyWords({ cents: 0, amount: 1.25, weight: true }).rest).toBe('1.3 lb for your family'));
  it('packages, too small a saving to name', () =>
    expect(familyWords({ cents: 20, amount: 2, weight: false })).toEqual({ strong: null, rest: '2 to buy for your family' }));
});

describe('savesWords', () => {
  it('too small to name: just on sale', () =>
    expect(savesWords({ cents: 30, foods: ['eggs'] })).toEqual({ strong: 'On sale:', rest: 'eggs', joiner: ' ' }));
  it('an amount', () =>
    expect(savesWords({ cents: 390, foods: ['chicken thighs', 'bell peppers'] })).toEqual({
      strong: 'Saves about $4', rest: 'chicken thighs, bell peppers', joiner: ' · ',
    }));
  it('no foods', () => {
    expect(savesWords({ cents: 0, foods: [] })).toBeNull();
    expect(savesWords({ cents: 390, foods: [] })).toBeNull();
  });
});

describe('salesLine', () => {
  const of = (...foods: string[]): Sale[] => foods.map((food) => sale({ food }, { food }));
  it('none', () => expect(salesLine([], 'Fred Meyer')).toBeNull());
  it('one', () => expect(salesLine(of('eggs'), 'Fred Meyer')).toBe('On sale at Fred Meyer: eggs'));
  it('names a QFC household’s store', () => expect(salesLine(of('eggs'), 'QFC')).toBe('On sale at QFC: eggs'));
  it('two', () => expect(salesLine(of('eggs', 'milk'), 'Fred Meyer')).toBe('On sale at Fred Meyer: eggs, milk'));
  it('three', () => expect(salesLine(of('eggs', 'milk', 'onions'), 'Fred Meyer')).toBe('On sale at Fred Meyer: eggs, milk and 1 more'));
  it('eleven', () =>
    expect(salesLine(of('eggs', 'milk', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'), 'Fred Meyer')).toBe('On sale at Fred Meyer: eggs, milk and 9 more'));
});

describe('store, stale and offline lines', () => {
  it('names the place and the weekday', () =>
    expect(storeLine('Fred Meyer - Tacoma-Sprague', '2026-12-02', '2026-12-04', ['FRED'])).toBe('Fred Meyer · Tacoma-Sprague · prices checked Wednesday'));
  it('a QFC store', () =>
    expect(storeLine('QFC - Tacoma Proctor', '2026-12-02', '2026-12-04', ['FRED'])).toBe('QFC · Tacoma Proctor · prices checked Wednesday'));
  it('a name without the dash is taken whole', () =>
    expect(storeLine('Fred Meyer Tacoma-Sprague', '2026-12-02', '2026-12-04', ['FRED'])).toBe('Fred Meyer Tacoma-Sprague · prices checked Wednesday'));
  it('checked today: still the weekday', () =>
    expect(storeLine('Fred Meyer - Tacoma-Sprague', '2026-12-02', '2026-12-02', ['FRED'])).toBe('Fred Meyer · Tacoma-Sprague · prices checked Wednesday'));
  it('six days old: the weekday', () =>
    expect(storeLine(null, '2026-11-26', '2026-12-02', ['FRED'])).toBe('Fred Meyer · prices checked Thursday'));
  it('seven days old: the date', () =>
    expect(storeLine('Fred Meyer - Tacoma-Sprague', '2026-11-25', '2026-12-02', ['FRED'])).toBe('Fred Meyer · Tacoma-Sprague · prices checked Nov 25'));
  it('no name', () => expect(storeLine(null, '2026-12-02', '2026-12-04', ['FRED'])).toBe('Fred Meyer · prices checked Wednesday'));
  it('a name that is only "Fred Meyer"', () => expect(storeLine('Fred Meyer', '2026-12-02', '2026-12-04', ['FRED'])).toBe('Fred Meyer · prices checked Wednesday'));
  it('stale', () => expect(staleLine('2026-11-18')).toBe('Prices were last checked Nov 18. They may have changed.'));
  it('offline', () => expect(offlineLine('2026-12-02', '2026-12-04')).toBe('You’re offline. These are the prices from Wednesday.'));
  it('offline, older', () => expect(offlineLine('2026-11-18', '2026-12-04')).toBe('You’re offline. These are the prices from Nov 18.'));
});

describe('the small lines', () => {
  it('search', () => {
    expect(searchLabel('chicken thighs')).toBe('Search recipes with chicken thighs');
    expect(searchNoteFor('wed')).toBe('Opens Wednesday’s search with it typed in.');
  });
  it('counts', () => {
    expect(foodsCount(1)).toBe('1 food');
    expect(foodsCount(11)).toBe('11 foods');
    expect(showAll(7)).toBe('Show all 7');
  });
  it('on sale line', () => {
    expect(onSaleLine([])).toBeNull();
    expect(onSaleLine(['a'])).toEqual({ strong: 'On sale:', rest: 'a' });
    expect(onSaleLine(['a', 'b', 'c'])).toEqual({ strong: 'On sale:', rest: 'a, b, c' });
    expect(onSaleLine(['a', 'b', 'c', 'd'])).toEqual({ strong: 'On sale:', rest: 'a, b, c…' });
  });
  it('capital', () => {
    expect(capital('eggs')).toBe('Eggs');
    expect(capital('jalapeño peppers')).toBe('Jalapeño peppers');
    expect(capital('')).toBe('');
  });
});
