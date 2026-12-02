import { beforeEach, describe, expect, it, vi } from 'vitest';
import chicken from '../fixtures/kroger/products-chicken-thighs.json';
import locations from '../fixtures/kroger/locations-98402.json';
import empty from '../fixtures/kroger/products-empty.json';

vi.mock('@/lib/kroger/token', async (orig) => ({
  ...(await orig<typeof import('@/lib/kroger/token')>()),
  getKrogerToken: async () => 'tok',
}));

import { FAKE_SALE_STORE, fakeProductsResponse } from '@/lib/kroger/fake';
import { findLocations } from '@/lib/kroger/locations';
import { searchProducts, toCandidates } from '@/lib/kroger/products';
import { isNonFoodCategory } from '@/lib/domain/non-food';
import { perBase, poolOf, recommend } from '@/lib/domain/packages';

const fetchMock = vi.fn();
const reply = (body: unknown) => fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(body), { status: 200 }));

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  vi.stubEnv('KROGER_FAKE', '');
  vi.stubEnv('KROGER_CLIENT_ID', 'id');
  vi.stubEnv('KROGER_CLIENT_SECRET', 'secret');
  fetchMock.mockReset();
});

describe('searchProducts', () => {
  it('calls the products endpoint for the term and store', async () => {
    reply(chicken);
    await searchProducts('boneless chicken thighs', '70100390');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const u = new URL(url);
    expect(u.origin + u.pathname).toBe('https://api.kroger.com/v1/products');
    expect(u.searchParams.get('filter.term')).toBe('boneless chicken thighs');
    expect(u.searchParams.get('filter.locationId')).toBe('70100390');
    expect(u.searchParams.get('filter.limit')).toBe('20');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
  });

  it('gives the products request a timeout', async () => {
    reply(chicken);
    await searchProducts('boneless chicken thighs', '70100390');
    expect((fetchMock.mock.calls[0] as [string, RequestInit])[1].signal).toBeInstanceOf(AbortSignal);
  });

  it('returns no products for no results', async () => {
    reply({ data: [] });
    expect(await searchProducts('unobtainium', '1')).toEqual([]);
  });

  it('throws when Kroger answers with an error', async () => {
    fetchMock.mockResolvedValueOnce(new Response('no', { status: 500 }));
    await expect(searchProducts('rice', '1')).rejects.toThrow();
  });
});

describe('findLocations', () => {
  it('lists Fred Meyer first, then the other chains', async () => {
    reply(locations);
    const list = await findLocations('98402');
    const [url] = fetchMock.mock.calls[0] as [string];
    const u = new URL(url);
    expect(u.pathname).toBe('/v1/locations');
    expect(u.searchParams.get('filter.zipCode.near')).toBe('98402');
    expect(u.searchParams.get('filter.limit')).toBe('10');
    expect(list.map((l) => l.id)).toEqual(['70100390', '70100112', '01400376']);
    expect(list[0]).toEqual({
      id: '70100390', name: 'Fred Meyer - Tacoma-Stevens', chain: 'FRED', address: '1901 S 72nd St, Tacoma, WA 98408',
    });
  });
});

describe('KROGER_FAKE=1', () => {
  it('serves fixtures and never touches the network or the token', async () => {
    vi.stubEnv('KROGER_FAKE', '1');
    vi.stubEnv('KROGER_CLIENT_ID', '');
    const locs = await findLocations('98402');
    expect(locs[0]).toMatchObject({ id: '70100390', name: 'Fred Meyer - Tacoma-Stevens' });
    const found = toCandidates(await searchProducts('boneless chicken thighs', '70100390'), 'boneless chicken thighs');
    expect(found[0]?.name).toBe('Heritage Farm Boneless Skinless Chicken Thighs');
    expect(found[0]?.imageUrl).toMatch(/^https:\/\/www\.kroger\.com\//);
    expect(await searchProducts('unobtainium', '70100390')).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('the fake sale store (Tacoma-Sprague)', () => {
  const dataOf = (body: unknown) => (body as { data: Parameters<typeof toCandidates>[0] }).data;

  it('is Tacoma-Sprague', () => {
    expect(FAKE_SALE_STORE).toBe('70100112');
  });

  it('puts chicken thighs on sale there', () => {
    const found = toCandidates(dataOf(fakeProductsResponse('chicken thighs', FAKE_SALE_STORE)), 'chicken thighs');
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      upc: '0020000000101', name: 'Heritage Farm Boneless Skinless Chicken Thighs', sizeText: '1 lb', soldBy: 'WEIGHT',
      regularCents: 399, promoCents: 299, relevant: true, inStock: true, imageUrl: null,
    });
  });

  it('puts bell peppers and penne (5% off) on sale there', () => {
    const peppers = toCandidates(dataOf(fakeProductsResponse('bell peppers', FAKE_SALE_STORE)), 'bell peppers');
    expect(peppers).toEqual([expect.objectContaining({ upc: '0000000004065', name: 'Green Bell Pepper', sizeText: 'each', regularCents: 129, promoCents: 79, relevant: true })]);
    const penne = toCandidates(dataOf(fakeProductsResponse('penne pasta', FAKE_SALE_STORE)), 'pasta');
    expect(penne).toEqual([expect.objectContaining({ upc: '0001111085001', name: 'Kroger Penne Pasta', sizeText: '16 oz', regularCents: 199, promoCents: 189, relevant: true })]);
  });

  it('serves the live milk fixture there too', () => {
    const milk = toCandidates(dataOf(fakeProductsResponse('milk', FAKE_SALE_STORE)), 'milk');
    expect(milk.find((c) => c.name === 'Kroger Vitamin D Whole Milk')).toMatchObject({ regularCents: 299, promoCents: 249 });
  });

  it('leaves every other store, and no store, as it was', () => {
    expect(fakeProductsResponse('chicken thighs', '70100390')).toEqual(chicken);
    expect(fakeProductsResponse('chicken thighs')).toEqual(chicken);
    expect(fakeProductsResponse('bell pepper', '70100390')).toEqual(empty);
    expect(fakeProductsResponse('penne pasta')).toEqual(empty);
  });

  it('judges black beans by the food, not the term "canned black beans" (P6)', () => {
    const found = toCandidates(dataOf(fakeProductsResponse('black beans')), 'black beans');
    expect(found.find((c) => c.name === 'Simple Truth Organic Black Beans')?.relevant).toBe(true);
  });

  it('passes the store to the fake from searchProducts', async () => {
    vi.stubEnv('KROGER_FAKE', '1');
    const sale = toCandidates(await searchProducts('boneless chicken thighs', FAKE_SALE_STORE), 'chicken thighs');
    expect(sale[0]).toMatchObject({ upc: '0020000000101', promoCents: 299 });
    const plain = toCandidates(await searchProducts('boneless chicken thighs', '70100390'), 'chicken thighs');
    expect(plain[0]).toMatchObject({ upc: '0020000000001', promoCents: null });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('a list item never matches a health, beauty, household or pharmacy product', () => {
  const found = (term: string, relevance = term) =>
    toCandidates(((fakeProductsResponse(term) as { data: Parameters<typeof toCandidates>[0] }).data), relevance);

  it('the nasal strips the owner saw are not candidates for "into strips", or for "strips"', () => {
    for (const food of ['into strips', 'strips']) {
      const names = found('into strips', food).map((c) => c.name);
      expect(names).not.toContain('Breathe Right Extra Strength Tan Nasal Strips');
      expect(names).not.toContain('Band-Aid Flexible Fabric Adhesive Strips');
    }
  });

  it('keeps the food the same search found', () => {
    const c = found('bacon strips');
    expect(c.map((x) => x.name)).toEqual(['Kroger Hickory Smoked Bacon Strips']);
    expect(c[0].categories).toEqual(['Meat & Seafood']);
  });

  it('no match at all when the search found only non-food', () => {
    const only = (fakeProductsResponse('strips') as { data: Parameters<typeof toCandidates>[0] }).data.slice(0, 2);
    const c = toCandidates(only, 'strips');
    expect(c).toEqual([]);
    expect(recommend('strips', [], c).pick).toBeNull();
  });

  it('a search saved before categories were kept is still filtered once they are there, and never offered by the pool', () => {
    const nasal = { ...found('strips', 'strips')[0], categories: ['Health & Beauty'] };
    const bacon = found('bacon strips')[0];
    expect(poolOf([nasal, bacon]).map((c) => c.name)).toEqual([bacon.name]);
    expect(poolOf([nasal])).toEqual([]);
    expect(perBase('strips', 'count', [nasal])).toBeNull();
    expect(recommend('strips', [], [nasal]).pick).toBeNull();
  });

  it.each(['Health & Beauty', 'Personal Care', 'Pharmacy', 'Household', 'Cleaning Products', 'Vitamins', 'Pet Care', 'Baby Care & Beauty'])(
    '%s is not food',
    (category) => {
      expect(isNonFoodCategory([category])).toBe(true);
    },
  );
  it.each(['Meat & Seafood', 'Produce', 'Dairy', 'Natural & Organic', 'Frozen', 'Baking Goods', 'Deli'])('%s is food', (category) => {
    expect(isNonFoodCategory([category])).toBe(false);
  });
});
