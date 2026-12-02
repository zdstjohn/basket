import { personLabel } from '@/lib/domain/flags';
import { matchFood } from '@/lib/domain/families';
import { normFood } from '@/lib/domain/list';
import { householdServings } from '@/lib/domain/portions';
import { eatersOf, hasChange, liveChanges, meatSkippers, scaleMeal, swapCovers } from '@/lib/domain/scaling';
import type { Meal, Person, Quantity, Role } from '@/lib/domain/types';
import { isVague } from '@/lib/domain/units';
import { rawWords, words } from '@/lib/domain/words';
import { servingsText } from '@/lib/text/typography';
import { changeNotes, joinNames } from '@/lib/week/note';

// Pure: the cook list and what each step says about who eats what. No React, Next or database here.

export const COOK_COPY = {
  readyAsWritten: (base: number): string => `What you need · makes ${servingsText(base)}, right for your family`,
  readyScaled: 'What you need · for your family',
  stepLines: 'For this step',
  stepLinesScaled: 'For this step · for your family',
  inAll: 'in all',
  noSwap: 'no swap yet',
} as const;

export interface CookLine {
  canonical: string; // scaleMeal's canonical (normFood)
  qty: Quantity; // scaleMeal's quantity, unrounded
  role: Role;
  kind: 'recipe' | 'person_swap' | 'veg_swap';
  /** Who it is for when that is not everyone: "4 of you", "Daughter (4)", "Mom". Rendered as "for …". */
  forWhom: string | null;
  /** person_swap: the food it replaces (the change's `food`); otherwise null. */
  replaces: string | null;
  /** The recipe's own amount, for everyone, at a factor of 1: shown with no kitchen rounding. */
  asWritten: boolean;
  note?: string; // the recipe line's note ("diced", "15 oz each")
}

export type StepNote =
  | { tone: 'swap'; who: string; line: CookLine; instead: string } // "Mom: ¼ can black beans instead of the chicken."
  | { tone: 'change'; who: string; text: string }; // "Daughter (4): no mushrooms"

const isProtein = (role: Role): boolean => role === 'meat' || role === 'fish';

/** target ÷ base; exactly 1 when that is within 0.9–1.1 (inclusive), or when the base is unknown. */
export function cookFactor(target: number, base: number): number {
  if (!(base > 0) || !Number.isFinite(target)) return 1;
  const f = target / base;
  return f >= 0.9 - 1e-9 && f <= 1.1 + 1e-9 ? 1 : f;
}

function hasMeatOrFish(meal: Meal): boolean {
  return !meal.everyoneVegetarian && meal.ingredients.some((i) => isProtein(i.role));
}

/** The people the vegetarian swap goes to (the walk's rule, and `scaleMeal`'s): [] when there is no swap to give. */
function vegRecipients(meal: Meal, people: Person[]): Person[] {
  const swap = meal.vegSwap;
  if (!swap || !hasMeatOrFish(meal)) return [];
  return meatSkippers(meal, people).filter((p) => !hasChange(meal, p, swap.canonical));
}

interface Label {
  canonical: string;
  kind: CookLine['kind'];
  forWhom: string | null;
  replaces: string | null;
  recipeWhole: boolean; // a recipe line everyone eats
  note?: string;
}

/** The labels, walked in `scaleMeal`'s order. */
function walk(meal: Meal, people: Person[]): Label[] {
  const out: Label[] = [];
  for (const ing of meal.ingredients) {
    if (isProtein(ing.role) && meal.everyoneVegetarian) continue;
    const eaters = eatersOf(meal, ing, people);
    if (eaters.length === 0) continue;
    const forWhom =
      eaters.length === people.length ? null : eaters.length === 1 ? personLabel(eaters[0], people) : `${eaters.length} of you`;
    out.push({
      canonical: normFood(ing.canonical),
      kind: 'recipe',
      forWhom,
      replaces: null,
      recipeWhole: forWhom === null,
      ...(ing.note ? { note: ing.note } : {}),
    });
  }
  for (const c of liveChanges(meal, people)) {
    if (c.action !== 'swap' || !c.swap) continue;
    const person = people.find((p) => p.id === c.personId);
    if (!person) continue;
    out.push({
      canonical: normFood(c.swap.canonical),
      kind: 'person_swap',
      forWhom: personLabel(person, people),
      replaces: c.food,
      recipeWhole: false,
    });
  }
  const recipients = vegRecipients(meal, people);
  if (meal.vegSwap && recipients.length > 0) {
    out.push({ canonical: normFood(meal.vegSwap.canonical), kind: 'veg_swap', forWhom: joinNames(recipients), replaces: null, recipeWhole: false });
  }
  return out;
}

/** The cook list in the shopping list's own amounts (the live `scaleMeal`), with who each line is for. Never throws. */
export function cookLinesWith(meal: Meal, people: Person[], servingsOverride: number | null): { lines: CookLine[]; fellBack: boolean } {
  let scaled: ReturnType<typeof scaleMeal>;
  let f: number;
  try {
    const target = servingsOverride ?? householdServings(people);
    f = cookFactor(target, meal.baseServings);
    scaled = scaleMeal(meal, people, meal.baseServings * f);
  } catch {
    return { lines: [], fellBack: true };
  }
  let labels: Label[] | null;
  try {
    labels = walk(meal, people);
  } catch {
    labels = null;
  }
  const agrees = labels !== null && labels.length === scaled.length && labels.every((l, i) => l.canonical === normFood(scaled[i].canonical));
  if (!agrees || labels === null) {
    // Right amounts, no labels.
    return {
      lines: scaled.map((s) => ({ canonical: s.canonical, qty: s.qty, role: s.role, kind: 'recipe', forWhom: null, replaces: null, asWritten: false })),
      fellBack: true,
    };
  }
  const known = labels;
  return {
    lines: scaled.map((s, i) => {
      const l = known[i];
      return {
        canonical: s.canonical,
        qty: s.qty,
        role: s.role,
        kind: l.kind,
        forWhom: l.forWhom,
        replaces: l.replaces,
        asWritten: f === 1 && l.recipeWhole,
        ...(l.note ? { note: l.note } : {}),
      };
    }),
    fellBack: false,
  };
}

export function cookLines(meal: Meal, people: Person[], servingsOverride: number | null): CookLine[] {
  return cookLinesWith(meal, people, servingsOverride).lines;
}

// Kitchen rounding.
const G_PER_OZ = 28.349523125;
const G_PER_LB = 453.59237;
const ML_PER_TSP = 4.92892159;
const ML_PER_TBSP = 14.78676478;
const ML_PER_CUP = 236.5882365;
const CUP_PARTS = [0, 1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4, 1];

const nearest = (x: number, step: number): number => Math.round(x / step) * step;

function nearestCups(cups: number): number {
  const whole = Math.floor(cups);
  let best = whole;
  for (const part of CUP_PARTS) {
    const c = whole + part;
    if (Math.abs(c - cups) < Math.abs(best - cups)) best = c;
  }
  return best;
}

/** Rounds an amount the way a cook measures it; `Qty` then prints it with real fractions. */
export function kitchenQty(q: Quantity): Quantity {
  const a = q.amount;
  if (isVague(q) || !Number.isFinite(a) || a <= 0) return q;
  if (q.kind === 'mass') {
    if (a >= G_PER_LB) return { ...q, amount: nearest(a / G_PER_LB, 0.25) * G_PER_LB };
    const oz = a / G_PER_OZ;
    const r = oz < 4 ? Math.max(0.5, nearest(oz, 0.5)) : Math.round(oz);
    return { ...q, amount: r * G_PER_OZ };
  }
  if (q.kind === 'volume') {
    if (a >= ML_PER_CUP / 4) return { ...q, amount: nearestCups(a / ML_PER_CUP) * ML_PER_CUP };
    if (a >= ML_PER_TBSP) return { ...q, amount: nearest(a / ML_PER_TBSP, 0.5) * ML_PER_TBSP };
    return { ...q, amount: Math.max(1 / 8, nearest(a / ML_PER_TSP, 0.25)) * ML_PER_TSP };
  }
  return { ...q, amount: a < 1 ? Math.max(0.25, nearest(a, 0.25)) : nearest(a, 0.5) };
}

// Word matching (no AI): which lines a step's words name.
const DESCRIPTORS = new Set([
  'yellow', 'red', 'white', 'green', 'black', 'brown', 'fresh', 'dried', 'ground', 'boneless', 'skinless', 'large',
  'small', 'medium', 'baby', 'whole', 'extra', 'virgin', 'low', 'sodium', 'unsalted', 'salted', 'canned', 'frozen',
  'chopped', 'sliced', 'diced', 'minced', 'shredded', 'crusty', 'ripe', 'raw', 'cooked', 'italian', 'flank',
].map((w) => words(w)[0]));

const MEAT_WORDS = new Set(['meat', 'protein', 'poultry']);
const FISH_WORDS = new Set(['fish', 'seafood']);

/** A name's words with the descriptors set aside; all of them when every word is a descriptor. */
function nameWords(name: string): string[] {
  const all = words(name);
  const kept = all.filter((w) => !DESCRIPTORS.has(w));
  return kept.length > 0 ? kept : all;
}

function head(name: string): string | null {
  const w = nameWords(name);
  return w.length > 0 ? w[w.length - 1] : null;
}

/** The index in `stepWords` of the word that names this recipe line, or -1. */
function recipeMatch(stepWords: string[], line: CookLine, recipes: CookLine[]): number {
  const h = head(line.canonical);
  if (h !== null) {
    const i = stepWords.indexOf(h);
    if (i >= 0) return i;
  }
  const own = words(line.canonical).filter((w) => !DESCRIPTORS.has(w) && w !== h);
  for (const w of own) {
    const i = stepWords.indexOf(w);
    if (i < 0) continue;
    const shared = recipes.some((o) => o !== line && words(o.canonical).includes(w));
    if (!shared || isProtein(line.role)) return i;
  }
  const generic = line.role === 'meat' ? MEAT_WORDS : line.role === 'fish' ? FISH_WORDS : null;
  if (generic) return stepWords.findIndex((w) => generic.has(w));
  return -1;
}

interface Matched { line: CookLine; at: number }

/** Where a step stands: its words, the recipe lines it names (and at which word), and whether one of them is the meat. */
interface StepHits { stepWords: string[]; hits: Map<CookLine, number>; meatNamed: boolean }

function stepHits(step: string, lines: CookLine[]): StepHits {
  const stepWords = words(step);
  const recipes = lines.filter((l) => l.kind === 'recipe');
  const hits = new Map<CookLine, number>();
  for (const l of recipes) {
    const i = recipeMatch(stepWords, l, recipes);
    if (i >= 0) hits.set(l, i);
  }
  return { stepWords, hits, meatNamed: [...hits.keys()].some((l) => isProtein(l.role)) };
}

/** True when the step names `food`: by its head word, or through a recipe line it names that is that food. */
function namesFood(s: StepHits, food: string): boolean {
  const h = head(food);
  if (h !== null && s.stepWords.includes(h)) return true;
  return [...s.hits.keys()].some((l) => matchFood(food, l.canonical) !== null);
}

/**
 * The steps a person's swap goes on: the steps that name the food it replaces; else the steps that name the meat;
 * else step 1. A swap is never on no step.
 */
function swapSteps(replaces: string, all: StepHits[]): number[] {
  const own = all.flatMap((s, i) => (namesFood(s, replaces) ? [i] : []));
  if (own.length > 0) return own;
  const meat = all.flatMap((s, i) => (s.meatNamed ? [i] : []));
  return meat.length > 0 ? meat : [0];
}

type Place = { steps: string[]; index: number };

function matchStep(step: string, lines: CookLine[], place?: Place): Matched[] {
  const here = stepHits(step, lines);
  let all: StepHits[] | null = null;
  const out: Matched[] = [];
  for (const l of lines) {
    if (l.kind === 'recipe') {
      const i = here.hits.get(l);
      if (i !== undefined) out.push({ line: l, at: i });
    } else if (l.kind === 'person_swap') {
      if (l.replaces === null) continue;
      if (place) {
        all ??= place.steps.map((s) => stepHits(s, lines));
        if (swapSteps(l.replaces, all).includes(place.index)) out.push({ line: l, at: -1 });
      } else if (namesFood(here, l.replaces)) {
        out.push({ line: l, at: -1 });
      }
    } else if (here.meatNamed) {
      out.push({ line: l, at: -1 });
    }
  }
  return out;
}

/**
 * The lines a step names, in list order. Given every step (`place`), a person's swap that no step names by its food
 * goes on the steps that name the meat, or on step 1.
 */
export function stepLines(step: string, lines: CookLine[], place?: Place): CookLine[] {
  return matchStep(step, lines, place).map((m) => m.line);
}

/** Canonicals of recipe lines named in two or more steps (the step shows "in all" beside them). */
export function usedInSeveralSteps(steps: string[], lines: CookLine[]): Set<string> {
  const counts = new Map<string, number>();
  for (const step of steps) {
    for (const l of stepLines(step, lines)) {
      if (l.kind === 'recipe') counts.set(l.canonical, (counts.get(l.canonical) ?? 0) + 1);
    }
  }
  const out = new Set<string>();
  for (const l of lines) if ((counts.get(l.canonical) ?? 0) >= 2) out.add(l.canonical);
  return out;
}

/** "boneless chicken thighs" → "chicken thighs": the name as written, without its descriptor words. */
function plainName(canonical: string): string {
  const raw = rawWords(canonical);
  const kept = raw.filter((w) => !DESCRIPTORS.has(words(w)[0] ?? w));
  return kept.length > 0 ? kept.join(' ') : canonical;
}

/**
 * The notes a step carries about who eats what. `at` null = Get ready (every note); else the step at `index`.
 * The swap's `who` is worked out from the household, never read from a line's label.
 */
export function notesFor(at: { steps: string[]; index: number } | null, meal: Meal, people: Person[], lines: CookLine[]): StepNote[] {
  const recipes = lines.filter((l) => l.kind === 'recipe');
  let matched: Matched[];
  let stepRaw: string[] = [];
  if (at === null) {
    matched = recipes.map((line) => ({ line, at: -1 }));
  } else {
    const step = at.steps[at.index] ?? '';
    stepRaw = rawWords(step);
    matched = matchStep(step, lines).filter((m) => m.line.kind === 'recipe');
  }

  // The swap line: the veg_swap line, or (labels fell back) the line that is the vegetarian swap's food.
  const recipients = vegRecipients(meal, people);
  const vegName = meal.vegSwap ? normFood(meal.vegSwap.canonical) : null;
  const swapLine =
    recipients.length === 0
      ? null
      : (lines.find((l) => l.kind === 'veg_swap') ?? (vegName === null ? undefined : lines.find((l) => l.canonical === vegName)) ?? null);

  // The meat this step names, and the word it was named by.
  let instead: string | null = null;
  const named = matched.find((m) => isProtein(m.line.role));
  if (named) {
    instead = at === null ? plainName(named.line.canonical) : (stepRaw[named.at] ?? plainName(named.line.canonical));
  } else if (hasMeatOrFish(meal)) {
    // No step names the meat: its notes go on Get ready and on step 1.
    const onStepOne =
      at === null ||
      (at.index === 0 && !at.steps.some((s) => matchStep(s, lines).some((m) => m.line.kind === 'recipe' && isProtein(m.line.role))));
    if (onStepOne) {
      const meatName = recipes.find((l) => isProtein(l.role))?.canonical ?? meal.ingredients.find((i) => isProtein(i.role))?.canonical;
      if (meatName !== undefined) instead = plainName(normFood(meatName));
    }
  }

  const notes: StepNote[] = [];
  const skippers = meatSkippers(meal, people);
  if (instead !== null) {
    if (swapLine) notes.push({ tone: 'swap', who: joinNames(recipients), line: swapLine, instead });
    for (const p of skippers) {
      if (!swapCovers(meal, p, people)) notes.push({ tone: 'change', who: personLabel(p, people), text: COOK_COPY.noSwap });
    }
  }

  // A person's own swap is on the steps `swapSteps` gives it (never on none). Where that step is about the meat and
  // the swap is their main in its place, it reads like the vegetarian swap; otherwise as their change.
  const live = liveChanges(meal, people);
  let all: StepHits[] | null = null;
  const changes: typeof live = [];
  for (const c of live) {
    if (at === null) {
      changes.push(c);
      continue;
    }
    if (c.action !== 'swap' || !c.swap) {
      if (matched.some((m) => matchFood(c.food, m.line.canonical) !== null)) changes.push(c);
      continue;
    }
    all ??= at.steps.map((s) => stepHits(s, lines));
    if (!swapSteps(c.food, all).includes(at.index)) continue;
    const person = people.find((p) => p.id === c.personId);
    const vegName = meal.vegSwap?.canonical;
    const main =
      person !== undefined &&
      skippers.includes(person) &&
      !recipients.includes(person) &&
      (c.swap.role === 'veg_protein' || (vegName !== undefined && matchFood(c.food, vegName) !== null));
    const who = person ? personLabel(person, people) : '';
    const name = normFood(c.swap.canonical);
    const line =
      lines.find((l) => l.kind === 'person_swap' && l.replaces === c.food && l.canonical === name && l.forWhom === who) ??
      lines.find((l) => l.kind === 'recipe' && l.canonical === name);
    if (instead !== null && main && line) notes.push({ tone: 'swap', who, line, instead });
    else changes.push(c);
  }
  for (const text of changeNotes({ ...meal, personChanges: changes }, people)) {
    const cut = text.indexOf(': ');
    notes.push(cut < 0 ? { tone: 'change', who: '', text } : { tone: 'change', who: text.slice(0, cut), text: text.slice(cut + 2) });
  }
  return notes;
}

const oneDecimal = (n: number): string => n.toFixed(1).replace(/\.0$/, '');

/** One line on why the list's numbers differ from the step's, or null when the recipe is cooked as written. */
export function scaleLine(meal: Meal, people: Person[], servingsOverride: number | null): string | null {
  const target = servingsOverride ?? householdServings(people);
  const f = cookFactor(target, meal.baseServings);
  if (f === 1) return null;
  return `The recipe makes ${oneDecimal(meal.baseServings)} servings. This list is ${f < 1 ? 'cut' : 'raised'} to your ${oneDecimal(target)}, so go by it and not by numbers in the step.`;
}
