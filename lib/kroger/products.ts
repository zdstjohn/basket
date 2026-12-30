import 'server-only';
import { eachGramsKnown } from '@/lib/domain/density';
import { saysFood } from '@/lib/domain/food-match';
import type { Candidate } from '@/lib/domain/packages';
import { isNonFoodCategory } from '@/lib/domain/non-food';
import { krogerImageUrl } from '@/lib/list/prices';
import { fakeProductsResponse } from './fake';
import { krogerGet } from './http';
import { parseSize } from './size';
import { isKrogerFake } from './token';

export interface KrogerProduct {
  productId?: string;
  upc?: string;
  brand?: string;
  categories?: string[];
  description?: string;
  images?: { perspective?: string; featured?: boolean; sizes?: { size?: string; url?: string }[] }[];
  items?: {
    itemId?: string;
    size?: string;
    soldBy?: string;
    price?: { regular?: number; promo?: number };
    inventory?: { stockLevel?: string };
  }[];
}

const MAX_CANDIDATES = 10;
const UPC = /^\d{13}$/;

/** The product's featured front photo: small, else thumbnail; only https on www.kroger.com. */
function imageOf(p: KrogerProduct): string | null {
  const fronts = (p.images ?? []).filter((i) => i.perspective === 'front');
  const front = fronts.find((i) => i.featured) ?? fronts[0];
  if (!front) return null;
  const pick = (size: string) => front.sizes?.find((s) => s.size === size)?.url;
  return krogerImageUrl(pick('small') ?? pick('thumbnail'));
}

const toCents = (dollars: number | undefined): number => Math.round((dollars ?? 0) * 100);

/** Up to ten products as candidates, in Kroger's order; products with no usable price or UPC are left out. */
export function toCandidates(products: KrogerProduct[], term: string): Candidate[] {
  const out: Candidate[] = [];
  for (const p of products) {
    if (out.length >= MAX_CANDIDATES) break;
    const upc = p.upc ?? p.productId ?? '';
    if (!p.description || !UPC.test(upc)) continue;
    // Health, beauty, household and pharmacy products are not groceries: never a candidate for a list item.
    if (isNonFoodCategory(p.categories)) continue;
    const item = (p.items ?? []).find((i) => (i.price?.regular ?? 0) > 0 || (i.price?.promo ?? 0) > 0);
    if (!item) continue;
    const promo = toCents(item.price?.promo);
    const regular = toCents(item.price?.regular) || promo;
    out.push({
      upc,
      name: p.description,
      brand: p.brand ?? null,
      sizeText: item.size ?? '',
      size: item.size ? parseSize(item.size, eachGramsKnown(term)) : null,
      soldBy: item.soldBy === 'WEIGHT' ? 'WEIGHT' : 'UNIT',
      regularCents: regular,
      promoCents: promo > 0 && promo < regular ? promo : null,
      imageUrl: imageOf(p),
      relevant: saysFood(p.description, term),
      inStock: item.inventory?.stockLevel !== 'TEMPORARILY_OUT_OF_STOCK',
      ...(Array.isArray(p.categories) ? { categories: p.categories.filter((c): c is string => typeof c === 'string').slice(0, 5) } : {}),
    });
  }
  return out;
}

/** Kroger's first twenty products for a search term at one store. */
export async function searchProducts(term: string, locationId: string): Promise<KrogerProduct[]> {
  const body = isKrogerFake()
    ? (fakeProductsResponse(term, locationId) as { data?: KrogerProduct[] })
    : await krogerGet<{ data?: KrogerProduct[] }>('/products', {
        'filter.term': term,
        'filter.locationId': locationId,
        'filter.limit': '20',
      });
  return body.data ?? [];
}
