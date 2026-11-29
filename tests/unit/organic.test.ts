import { describe, expect, it } from 'vitest';
import type { Candidate } from '@/lib/domain/packages';
import { isOrganic, ORGANIC_ROLES, organicTerm } from '@/lib/domain/organic';

const cand = (name: string, brand: string | null = null): Candidate => ({
  upc: '0001111000001', name, brand, sizeText: '15 oz', size: null, soldBy: 'UNIT', regularCents: 129,
  promoCents: null, imageUrl: null, relevant: true, inStock: true,
});

describe('isOrganic', () => {
  it('is true when the name says organic', () => {
    expect(isOrganic(cand('Simple Truth Organic Black Beans', 'Simple Truth'))).toBe(true);
  });
  it('is true when only the brand says organic', () => {
    expect(isOrganic(cand('Whole Milk', 'Organic Valley'))).toBe(true);
  });
  it('is false for a word that only contains organic', () => {
    expect(isOrganic(cand('Inorganic Fertilizer', 'Inorganics Co'))).toBe(false);
  });
  it('ignores case and punctuation around the word', () => {
    expect(isOrganic(cand('ORGANIC baby spinach'))).toBe(true);
    expect(isOrganic(cand('Baby Spinach (Organic)'))).toBe(true);
    expect(isOrganic(cand('Kroger Baby Spinach', null))).toBe(false);
  });
});

describe('organicTerm', () => {
  it('puts organic before the food', () => {
    expect(organicTerm('black beans')).toBe('organic black beans');
  });
});

describe('ORGANIC_ROLES', () => {
  it('is produce, dairy, meat, fish, and beans and tofu', () => {
    expect([...ORGANIC_ROLES].sort()).toEqual(['dairy', 'fish', 'meat', 'produce', 'veg_protein']);
  });
});
