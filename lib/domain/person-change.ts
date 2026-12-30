import type { PersonChange, Role, VegSwap } from './types';

// The checks of PersonChangeSchema (lib/ai/schemas.ts) by hand. Every screen reads saved meals, so using the schema there sent
// the whole validation library (52 KB) to the phone with each of them. tests/unit/person-change.test.ts holds the two together.
const ROLES: readonly string[] = ['meat', 'fish', 'veg_protein', 'produce', 'dairy', 'bakery', 'frozen', 'pantry', 'other'] satisfies Role[];

const text = (v: unknown, max: number): v is string => typeof v === 'string' && v.length >= 1 && v.length <= max;
const record = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function readSwap(v: unknown): VegSwap | null {
  if (!record(v)) return null;
  const { canonical, amountPerServing, unit, role } = v;
  if (!text(canonical, 80) || !text(unit, 30)) return null;
  if (typeof amountPerServing !== 'number' || !Number.isFinite(amountPerServing) || amountPerServing <= 0) return null;
  if (typeof role !== 'string' || !ROLES.includes(role)) return null;
  return { canonical, amountPerServing, unit, role: role as Role };
}

/** One person's change to one food, with only the fields it should have; null when it does not check out. */
export function readPersonChange(v: unknown): PersonChange | null {
  if (!record(v)) return null;
  const { personId, food, action } = v;
  if (!text(personId, 80) || !text(food, 40)) return null;
  if (action !== 'leave_out' && action !== 'swap') return null;
  if (v.swap === undefined) return action === 'swap' ? null : { personId, food, action };
  const swap = readSwap(v.swap);
  return swap && { personId, food, action, swap };
}
