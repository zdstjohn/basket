import { formatMoney } from './money-input';

export type BudgetState = 'green' | 'amber' | 'red';

export function budgetState(totalCents: number, targetCents: number, cushionCents: number): BudgetState {
  if (totalCents <= targetCents) return 'green';
  if (totalCents <= targetCents + cushionCents) return 'amber';
  return 'red';
}

export type BudgetSentenceParts = {
  state: 'under' | 'wiggle' | 'past';
  lead: string;
  total: string;
  of: string;
  note: string;
  noteAmount: string | null;
  caveat: string | null;
};

const typed = (cents: number) => formatMoney(cents, { zero: 'drop' });

/** The week against the budget, in parts: the total always shows cents, amounts the family typed drop ".00". */
export function budgetSentence(
  totalCents: number,
  targetCents: number,
  cushionCents: number,
  /** missing: things to buy that have no price yet, so the total is only a floor and nothing says how much is left. */
  opts: { exact: boolean; missing?: number },
): BudgetSentenceParts {
  const t = Number.isFinite(totalCents) ? Math.round(totalCents) : 0;
  const s = budgetState(t, targetCents, cushionCents);
  const total = formatMoney(t);
  const missing = opts.missing ?? 0;
  const unpriced = missing > 0 ? `${missing} ${missing === 1 ? 'item isn’t' : 'items aren’t'} priced yet, so the real total is higher.` : null;
  const lead = `${opts.exact ? 'This week’s total: ' : 'In the basket so far: '}${unpriced ? 'at least ' : ''}`;
  const more = unpriced ? ` ${unpriced}` : '';
  const caveat = opts.exact ? null : 'Estimated total, for the amounts you’ll use';
  if (!(targetCents > 0)) {
    return { state: 'under', lead, total, of: '', note: unpriced ?? '', noteAmount: null, caveat };
  }
  if (s === 'green') {
    const left = typed(targetCents - t);
    return {
      state: 'under',
      lead,
      total,
      of: ` of ${typed(targetCents)}`,
      note: unpriced ?? (cushionCents > 0 ? `${left} left, plus ${typed(cushionCents)} wiggle room if you need it.` : `${left} left.`),
      noteAmount: null,
      caveat,
    };
  }
  const of = ` of ${typed(targetCents)}.`;
  if (s === 'amber') {
    return { state: 'wiggle', lead: unpriced ? 'At least ' : '', total, of, note: `${typed(t - targetCents)} into the wiggle room.${more}`, noteAmount: null, caveat };
  }
  const past = typed(t - targetCents - cushionCents);
  return {
    state: 'past',
    lead: unpriced ? 'At least ' : '',
    total,
    of,
    note: `${cushionCents > 0 ? `${past} past the wiggle room.` : `${past} over.`}${more}`,
    noteAmount: past,
    caveat,
  };
}
