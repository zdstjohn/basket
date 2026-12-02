import { afterEach, describe, expect, it, vi } from 'vitest';
import { cartChains } from '@/lib/kroger/cart-chains';

afterEach(() => vi.unstubAllEnvs());

describe('cartChains', () => {
  it('defaults to Fred Meyer', () => {
    vi.stubEnv('KROGER_CART_CHAINS', '');
    expect(cartChains()).toEqual(['FRED']);
  });
  it('is Fred Meyer when unset', () => {
    delete process.env.KROGER_CART_CHAINS;
    expect(cartChains()).toEqual(['FRED']);
  });
  it('trims and upper-cases', () => {
    vi.stubEnv('KROGER_CART_CHAINS', ' fred, qfc ');
    expect(cartChains()).toEqual(['FRED', 'QFC']);
  });
  it('keeps only FRED and QFC', () => {
    vi.stubEnv('KROGER_CART_CHAINS', 'ralphs');
    expect(cartChains()).toEqual(['FRED']);
    vi.stubEnv('KROGER_CART_CHAINS', 'QFC');
    expect(cartChains()).toEqual(['QFC']);
  });
});
