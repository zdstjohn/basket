import 'server-only';
import babySpinach from '@/tests/fixtures/kroger/products-baby-spinach.json';
import blackBeans from '@/tests/fixtures/kroger/products-black-beans.json';
import chickenThighs from '@/tests/fixtures/kroger/products-chicken-thighs.json';
import eggs from '@/tests/fixtures/kroger/products-eggs.json';
import empty from '@/tests/fixtures/kroger/products-empty.json';
import honey from '@/tests/fixtures/kroger/products-honey.json';
import koshersalt from '@/tests/fixtures/kroger/products-kosher-salt.json';
import locations from '@/tests/fixtures/kroger/locations-98402.json';
import milk from '@/tests/fixtures/kroger/products-milk.json';
import oliveOil from '@/tests/fixtures/kroger/products-olive-oil.json';
import rolledOats from '@/tests/fixtures/kroger/products-rolled-oats.json';
import saleBellPeppers from '@/tests/fixtures/kroger/products-sale-bell-peppers.json';
import strips from '@/tests/fixtures/kroger/products-strips.json';
import saleChickenThighs from '@/tests/fixtures/kroger/products-sale-chicken-thighs.json';
import salePenne from '@/tests/fixtures/kroger/products-sale-penne.json';

/** Stand-ins for the two Kroger responses (KROGER_FAKE=1), served from tests/fixtures/kroger. */
export const fakeLocationsResponse = (zip: string): unknown => (zip === '98402' ? locations : empty);

const BY_KEYWORD: [string, unknown][] = [
  ['chicken thigh', chickenThighs],
  ['black bean', blackBeans],
  ['egg', eggs],
  ['milk', milk],
  ['kosher salt', koshersalt],
  ['olive oil', oliveOil],
  ['honey', honey],
  // A term whose words fit health and pharmacy products as well as food: the match must keep to the food.
  ['strips', strips],
  // Prefer organic: a produce food and a pantry food, each with a dearer organic product.
  ['baby spinach', babySpinach],
  ['rolled oats', rolledOats],
];

/** Fred Meyer Tacoma-Sprague: the one fake store with sales of its own. */
export const FAKE_SALE_STORE = '70100112';

// Three real sales here (chicken thighs, bell peppers, and milk from BY_KEYWORD); penne is 5% off, which is not a sale.
const SALE_BY_KEYWORD: [string, unknown][] = [
  ['chicken thigh', saleChickenThighs],
  ['bell pepper', saleBellPeppers],
  ['penne', salePenne],
];

export const fakeProductsResponse = (term: string, locationId?: string): unknown => {
  const t = term.toLowerCase();
  const find = (list: [string, unknown][]) => list.find(([k]) => t.includes(k))?.[1];
  return (locationId === FAKE_SALE_STORE ? find(SALE_BY_KEYWORD) : undefined) ?? find(BY_KEYWORD) ?? empty;
};

/** The one product the fake cart refuses, so the "some items were rejected" path can be run without Kroger. */
export const FAKE_REJECTED_UPC = '0020000000999';

/** Stand-in for PUT /v1/cart/add (KROGER_FAKE=1): everything is added except FAKE_REJECTED_UPC. */
export const fakeCartResult = (upcs: string[]): { ok: string[]; rejected: string[] } => ({
  ok: upcs.filter((u) => u !== FAKE_REJECTED_UPC),
  rejected: upcs.filter((u) => u === FAKE_REJECTED_UPC),
});
