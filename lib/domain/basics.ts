// The usual breakfasts and lunchboxes as amounts. Pure: no lib/db, React or Next imports.
import { cleanFoodName } from './food-name';
import { normFood } from './list';
import { eatsRole, portionFactor } from './portions';
import { guessRole } from './roles';
import type { ScaledLine } from './scaling';
import type { Person, Role } from './types';
import { quantityOrCount } from './units';
import type { Day } from './weeks';

export type BasicSlot = 'breakfast' | 'lunch';
export type PickKind = 'main' | 'side' | 'snack';
export interface PickFood { canonical: string; amount: number; unit: string; role: Role }
export interface Pick { key: string; name: string; short?: string; kind: PickKind; foods: PickFood[] }
export interface Basic { id: string; slot: BasicSlot; personId: string | null; days: Day[]; picks: Pick[] }

/** What goes in one lunchbox: 1 main, 2 sides and 1 snack. */
export const PER_BOX: Readonly<Record<PickKind, number>> = { main: 1, side: 2, snack: 1 };
export const MAX_PICKS = 24;
export const MAX_FOODS = 6;
export const MAX_NAME = 60;
export const MAX_AMOUNT = 1000;
const MAX_SHORT = 30;
const MAX_CANONICAL = 80;
const MAX_UNIT = 20;

const KINDS: readonly PickKind[] = ['main', 'side', 'snack'];
const ROLES: readonly Role[] = ['meat', 'fish', 'veg_protein', 'produce', 'dairy', 'bakery', 'frozen', 'pantry', 'other'];

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function cleanFood(raw: unknown): PickFood | null {
  if (!isRecord(raw)) return null;
  const { canonical, amount, unit, role } = raw;
  if (typeof canonical !== 'string' || typeof unit !== 'string') return null;
  const cleaned = cleanFoodName(canonical);
  if (cleaned === null) return null;
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0 || amount > MAX_AMOUNT) return null;
  if (typeof role !== 'string' || !(ROLES as readonly string[]).includes(role)) return null;
  return { canonical: normFood(cleaned).slice(0, MAX_CANONICAL), amount, unit: unit.trim().slice(0, MAX_UNIT), role: role as Role };
}

function cleanPick(raw: unknown): Pick | null {
  if (!isRecord(raw)) return null;
  const { key, name, short, kind, foods } = raw;
  if (typeof key !== 'string' || key === '' || typeof name !== 'string') return null;
  const trimmed = name.trim().slice(0, MAX_NAME).trim();
  if (trimmed === '' || typeof kind !== 'string' || !(KINDS as readonly string[]).includes(kind)) return null;
  if (!Array.isArray(foods) || foods.length > MAX_FOODS) return null;
  const clean: PickFood[] = [];
  for (const f of foods) {
    const c = cleanFood(f);
    if (!c) return null; // one bad food drops the whole pick
    clean.push(c);
  }
  const s = typeof short === 'string' ? short.trim() : '';
  const pick: Pick = { key, name: trimmed, kind: kind as PickKind, foods: clean };
  if (s.length >= 1 && s.length <= MAX_SHORT) pick.short = s;
  return pick;
}

/** What the database hands back, judged entry by entry: bad entries are left out, the first of a duplicate key wins. */
export function cleanPicks(raw: unknown): Pick[] {
  if (!Array.isArray(raw)) return [];
  const out: Pick[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    if (out.length >= MAX_PICKS) break;
    const p = cleanPick(entry);
    if (!p || seen.has(p.key)) continue;
    seen.add(p.key);
    out.push(p);
  }
  return out;
}

/** The units the package maths handles. A free-text unit ("pack", "bag", "box") would buy a whole retail package each time. */
export type OwnUnit = 'each' | 'oz' | 'cup';
export const OWN_UNITS: readonly OwnUnit[] = ['each', 'oz', 'cup'];

export function ownPick(kind: PickKind, name: string, amount: number, unit: OwnUnit, role?: Role): { pick: Pick } | { error: string } {
  const trimmed = name.trim();
  const cleaned = trimmed === '' ? null : cleanFoodName(name);
  if (cleaned === null) return { error: 'Give it a name.' };
  if (trimmed.length > MAX_NAME) return { error: 'Keep the name under 60 letters.' };
  if (!(Number.isFinite(amount) && amount > 0 && amount <= MAX_AMOUNT)) return { error: 'Enter an amount above zero.' };
  const u: OwnUnit = (OWN_UNITS as readonly string[]).includes(unit) ? unit : 'each';
  return {
    pick: {
      key: `own:${kind}:${normFood(name)}`,
      name: trimmed,
      kind,
      foods: [{ canonical: normFood(cleaned), amount, unit: u, role: role ?? guessRole(cleaned) ?? 'other' }],
    },
  };
}

/** The basic's days that count this week, in the week's own order. A day off drops a lunchbox; a planned dinner-time breakfast drops a breakfast. */
export function activeDays(basic: Basic, weekDays: Day[], o: { daysOff: Day[]; replaced: Day[] }): Day[] {
  const skip = basic.slot === 'lunch' ? o.daysOff : o.replaced;
  return weekDays.filter((d) => basic.days.includes(d) && !skip.includes(d));
}

export interface DayPlan { day: Day; picks: Pick[] }

/** A stable number for a week, the same for every day of it and one more each following week (counted from the Monday). */
export function weekIndex(weekStart: string): number {
  const ms = Date.parse(`${weekStart}T00:00:00Z`);
  if (!Number.isFinite(ms)) return 0;
  return Math.floor((Math.floor(ms / 86_400_000) + 3) / 7);
}

/**
 * Takes turns through the picks, day by day. `turns` is how many days of rotation came before this week (the week
 * index times the basic's days a week), so the order carries on from week to week and every pick gets its turn.
 */
export function planBasic(basic: Basic, days: Day[], turns = 0): DayPlan[] {
  const of = (kind: PickKind): Pick[] => basic.picks.filter((p) => p.kind === kind);
  const mains = of('main');
  if (mains.length === 0) return [];
  const sides = of('side');
  const snacks = of('snack');
  return days.map((day, n) => {
    const i = turns + n;
    const picks: Pick[] = [mains[i % mains.length]];
    if (basic.slot === 'lunch') {
      if (sides.length <= PER_BOX.side) picks.push(...sides);
      else for (let k = 0; k < PER_BOX.side; k++) picks.push(sides[(i * PER_BOX.side + k) % sides.length]);
      if (snacks.length > 0) picks.push(snacks[i % snacks.length]);
    }
    return { day, picks };
  });
}

/** One line per food per day; the list builder adds them up and rounds once. */
export function basicLines(basic: Basic, plan: DayPlan[], people: Person[], source: string): ScaledLine[] {
  const lines: ScaledLine[] = [];
  for (const { picks } of plan) {
    for (const pick of picks) {
      for (const food of pick.foods) {
        const canonical = normFood(food.canonical);
        if (basic.slot === 'lunch') {
          lines.push({ canonical, qty: quantityOrCount(food.amount, food.unit), role: food.role, sources: [source] });
          continue;
        }
        const eaters = people.filter((p) => eatsRole(p.diet, food.role));
        if (eaters.length === 0) continue;
        const factor = eaters.reduce((n, p) => n + portionFactor(p.age, p.appetite), 0);
        lines.push({ canonical, qty: quantityOrCount(food.amount * factor, food.unit), role: food.role, sources: [source] });
      }
    }
  }
  return lines;
}

export interface PlannedBasic { basic: Basic; person: Person | null; days: Day[]; plan: DayPlan[] }

export const isChild = (p: Person): boolean => p.age < 18;

export function weekBasics(
  basics: Basic[],
  people: Person[],
  weekDays: Day[],
  o: { daysOff: Day[]; breakfastPlanned: Day[]; weekStart: string },
  sourceFor: (b: Basic, p: Person | null) => string,
): { lines: ScaledLine[]; planned: PlannedBasic[] } {
  const lines: ScaledLine[] = [];
  const planned: PlannedBasic[] = [];
  for (const basic of basics) {
    let person: Person | null = null;
    if (basic.slot === 'lunch') {
      person = people.find((p) => p.id === basic.personId) ?? null;
      if (!person || !isChild(person)) continue;
    }
    const days = activeDays(basic, weekDays, { daysOff: o.daysOff, replaced: basic.slot === 'breakfast' ? o.breakfastPlanned : [] });
    const plan = planBasic(basic, days, weekIndex(o.weekStart) * basic.days.length);
    planned.push({ basic, person, days, plan });
    lines.push(...basicLines(basic, plan, people, sourceFor(basic, person)));
  }
  return { lines, planned };
}
