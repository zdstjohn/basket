import { describe, expect, it } from 'vitest';
import { PersonChangeSchema, RoleSchema } from '@/lib/ai/schemas';
import { readPersonChange } from '@/lib/domain/person-change';

const swap = { canonical: 'black beans', amountPerServing: 0.5, unit: 'can', role: 'pantry' };
const out = { personId: 'p1', food: 'mushrooms', action: 'leave_out' };
const swapped = { personId: 'p1', food: 'chicken', action: 'swap', swap };

// The phone checks saved changes by hand, the server with the schema: they must agree on every one.
const CASES: unknown[] = [
  out, swapped, { ...out, swap }, { ...out, extra: 1 }, { ...swapped, swap: { ...swap, extra: 1 } }, { ...out, swap: undefined },
  { ...swapped, swap: undefined }, { ...swapped, swap: null }, { ...out, swap: null }, { ...out, action: 'eat' }, { ...out, personId: '' },
  { ...out, personId: 'x'.repeat(80) }, { ...out, personId: 'x'.repeat(81) }, { ...out, food: 'x'.repeat(41) }, { ...out, food: 3 },
  ...[0, -1, NaN, Infinity, '1'].map((amountPerServing) => ({ ...swapped, swap: { ...swap, amountPerServing } })),
  ...[...RoleSchema.options, 'snack', null].map((role) => ({ ...swapped, swap: { ...swap, role } })),
  { ...swapped, swap: { ...swap, unit: '' } }, { ...swapped, swap: { ...swap, unit: 'x'.repeat(31) } }, { ...swapped, swap: { ...swap, canonical: 'x'.repeat(81) } },
  null, undefined, 'leave_out', 4, [], [out], {},
];

describe('readPersonChange', () => {
  it.each(CASES.map((c) => [JSON.stringify(c) ?? 'undefined', c]))('agrees with the schema on %s', (_, c) => {
    const parsed = PersonChangeSchema.safeParse(c);
    expect(readPersonChange(c)).toEqual(parsed.success ? parsed.data : null);
  });
});
