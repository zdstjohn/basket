import { describe, expect, it } from 'vitest';
import { safewayNote } from '@/lib/list/prices';
import { overBudgetTitle } from '@/lib/list/review';

describe('the Review over-budget title', () => {
  it('is exact with no Safeway rows counted', () => {
    expect(overBudgetTitle(1250, 0)).toBe('You’re $12.50 over your budget. Add to cart anyway?');
  });

  it('says about when Safeway guesses are in the total', () => {
    expect(overBudgetTitle(1250, 2)).toBe('You’re about $12.50 over your budget. Add to cart anyway?');
  });

  it('never goes below zero', () => {
    expect(overBudgetTitle(-300, 0)).toBe('You’re $0.00 over your budget. Add to cart anyway?');
  });

  it('the sheet note (safewayNote) is there with Safeway rows and absent without', () => {
    expect(safewayNote(2)).toBe('Includes 2 Safeway items at Basket’s estimate. Instacart’s prices and fees are its own.');
    expect(safewayNote(0)).toBeNull();
  });
});
