import { describe, expect, it } from 'vitest';
import { budgetSentence, budgetState } from '@/lib/domain/budget';

describe('budgetState', () => {
  it('is green up to and including the target', () => {
    expect(budgetState(18412, 20000, 2500)).toBe('green');
    expect(budgetState(20000, 20000, 2500)).toBe('green');
  });
  it('is amber within the cushion', () => {
    expect(budgetState(20001, 20000, 2500)).toBe('amber');
    expect(budgetState(22500, 20000, 2500)).toBe('amber');
  });
  it('is red above target plus cushion', () => {
    expect(budgetState(22501, 20000, 2500)).toBe('red');
  });
});

describe('budgetSentence', () => {
  it('under, estimated', () => {
    expect(budgetSentence(16800, 20000, 2500, { exact: false })).toEqual({ state: 'under', lead: 'In the basket so far: ', total: '$168.00', of: ' of $200', note: '$32 left, plus $25 wiggle room if you need it.', noteAmount: null, caveat: 'Estimated total, for the amounts you’ll use' });
  });
  it('under, exact, no cushion keeps real cents in the note', () => {
    expect(budgetSentence(16743, 20000, 0, { exact: true })).toMatchObject({ lead: 'This week’s total: ', total: '$167.43', note: '$32.57 left.', caveat: null });
  });
  it('wiggle', () => {
    expect(budgetSentence(21200, 20000, 2500, { exact: true })).toMatchObject({ state: 'wiggle', lead: '', total: '$212.00', of: ' of $200.', note: '$12 into the wiggle room.' });
  });
  it('past', () => {
    expect(budgetSentence(23600, 20000, 2500, { exact: true })).toMatchObject({ state: 'past', of: ' of $200.', note: '$11 past the wiggle room.', noteAmount: '$11' });
  });
  it('edges', () => {
    expect(budgetSentence(20000, 20000, 2500, { exact: true }).state).toBe('under');
    expect(budgetSentence(22500, 20000, 2500, { exact: true }).state).toBe('wiggle');
  });
  it('thousands', () => {
    expect(budgetSentence(123456, 1000000, 0, { exact: true })).toMatchObject({ total: '$1,234.56', of: ' of $10,000' });
  });
  it('zero cushion past reads "over"', () => {
    expect(budgetSentence(21200, 20000, 0, { exact: true })).toMatchObject({ state: 'past', note: '$12 over.', noteAmount: '$12' });
  });
  it('rounds fractional cents and survives NaN', () => {
    const f = budgetSentence(20000.4, 20000, 2500, { exact: true });
    expect(f).toMatchObject({ state: 'under', total: '$200.00' });
    expect(f.note).toContain('$0 left');
    const n = budgetSentence(NaN, 20000, 2500, { exact: true });
    expect(n.total).toBe('$0.00');
    expect(JSON.stringify(n)).not.toContain('NaN');
  });
  it('no budget: neutral, total only', () => {
    expect(budgetSentence(5000, 0, 0, { exact: true, missing: 1 })).toMatchObject({ lead: 'This week’s total: at least ', note: '1 item isn’t priced yet, so the real total is higher.' });
    expect(budgetSentence(5000, 0, 0, { exact: true })).toEqual({ state: 'under', lead: 'This week’s total: ', total: '$50.00', of: '', note: '', noteAmount: null, caveat: null });
  });
});

describe('budgetSentence with unpriced things to buy', () => {
  const say = (cents: number, missing: number) => {
    const p = budgetSentence(cents, 20000, 2500, { exact: true, missing });
    return `${p.lead}${p.total}${p.of} ${p.note}`;
  };
  it('never says how much is left', () => {
    expect(say(0, 6)).toBe('This week’s total: at least $0.00 of $200 6 items aren’t priced yet, so the real total is higher.');
    expect(say(0, 6)).not.toContain('left');
  });
  it('keeps what is already known when the priced part is over', () => {
    expect(say(21000, 2)).toBe('At least $210.00 of $200. $10 into the wiggle room. 2 items aren’t priced yet, so the real total is higher.');
    expect(say(23500, 1)).toBe('At least $235.00 of $200. $10 past the wiggle room. 1 item isn’t priced yet, so the real total is higher.');
  });
  it('says nothing extra when everything has a price', () => {
    expect(say(5000, 0)).toBe('This week’s total: $50.00 of $200 $150 left, plus $25 wiggle room if you need it.');
  });
});
