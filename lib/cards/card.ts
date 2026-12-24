import type { RecipeDraft } from '@/lib/ai/schemas';
import { cleanFoodName, cleanLines } from '@/lib/domain/food-name';
import { cleanMinutes, cleanSteps, cookMethod } from '@/lib/domain/method';
import { guessRole } from '@/lib/domain/roles';
import type { IngredientLine, VegSwap } from '@/lib/domain/types';
import { toQuantity } from '@/lib/domain/units';

// A recipe read from photos of a card or a cookbook page. Pure: the server cleans the model's answer into a CardRead,
// and the phone turns the CardRead plus the person's answers into a draft. A line nobody could read is never dropped
// quietly: it is asked about, and the recipe cannot be saved until it is answered.

export const MAX_PAGES = 4;
export const MAX_FROM = 60;
export const MAX_NOTE = 500;

/** Where a line sits on its photo, in thousandths of the photo: left, top, right, bottom. */
export type Box = [number, number, number, number];

export interface Choice {
  label: string;
  amount: number;
  unit: string;
}

/** What to ask about a line: pick one of two or three amounts, or type what it says. */
export type Ask = { kind: 'pick'; question: string; choices: Choice[] } | { kind: 'words'; question: string };

export interface CardItem {
  id: string;
  part: 'ingredient' | 'step';
  /** The words as they were read, with nothing tidied. */
  text: string;
  /** The photo it is on, from 0. */
  page: number;
  box: Box | null;
  /** Null for a step, and for an ingredient that could not be read as one. */
  line: IngredientLine | null;
  ask: Ask | null;
}

export type PageProblem = 'dark' | 'blurry' | 'cut_off' | 'not_recipe';

export interface CardRead {
  name: string;
  from: string | null;
  note: string | null;
  servings: number;
  /** False when the card does not say how many it feeds, so the number is a guess. */
  servingsWritten: boolean;
  totalMinutes: number | null;
  vegSwap: VegSwap | null;
  items: CardItem[];
}

/** What the reader answers: a recipe, or which photos could not be read. */
export type CardResult = { ok: true; read: CardRead } | { ok: false; pages: { page: number; problem: PageProblem }[] };

/** One answer, by item id. `skip`: it is not part of the recipe. */
export type Answer = { kind: 'pick'; choice: number } | { kind: 'words'; text: string } | { kind: 'as_read' } | { kind: 'skip' };
export type Answers = Record<string, Answer | undefined>;

const FRACTIONS: Record<string, number> = {
  '½': 1 / 2, '⅓': 1 / 3, '⅔': 2 / 3, '¼': 1 / 4, '¾': 3 / 4, '⅕': 1 / 5, '⅖': 2 / 5, '⅗': 3 / 5, '⅘': 4 / 5,
  '⅙': 1 / 6, '⅚': 5 / 6, '⅛': 1 / 8, '⅜': 3 / 8, '⅝': 5 / 8, '⅞': 7 / 8,
};
const GLYPH = `[${Object.keys(FRACTIONS).join('')}]`;
const NUMBER = `(?:\\d+\\s*${GLYPH}|\\d+[\\s-]+\\d+\\s*[/⁄]\\s*\\d+|\\d+\\s*[/⁄]\\s*\\d+|\\d+(?:\\.\\d+)?|\\.\\d+|${GLYPH})`;
const AMOUNT = new RegExp(`^(${NUMBER})(?:\\s*(?:-|–|to)\\s*(${NUMBER}))?\\s*(.*)$`, 'i');

function readNumber(raw: string): number {
  const s = raw.trim();
  const glyph = new RegExp(`^(\\d+)?\\s*(${GLYPH})$`).exec(s);
  if (glyph) return Number(glyph[1] ?? 0) + FRACTIONS[glyph[2]];
  const parts = /^(?:(\d+)[\s-]+)?(\d+)\s*[/⁄]\s*(\d+)$/.exec(s);
  if (parts) return Number(parts[1] ?? 0) + (Number(parts[3]) > 0 ? Number(parts[2]) / Number(parts[3]) : NaN);
  return Number(s);
}

/** Kitchen notes that stand in for a unit: "a pinch of salt", "splash milk". */
const VAGUE_UNIT = /^(?:an?\s+)?(?:(?:big|small|good|little)\s+)?(pinch|dash|splash|sprinkle|drizzle)(?:es|s)?\s+(?:of\s+)?(.+)$/i;

/** An ingredient typed as one line ("1 1/2 cups sharp cheddar, grated"), or null when it names no food. */
export function parseLine(raw: string): IngredientLine | null {
  const text = raw.normalize('NFC').replace(/\s+/g, ' ').trim();
  let amount = 1;
  let unit = 'each';
  let rest = text;
  const vague = VAGUE_UNIT.exec(text);
  const m = AMOUNT.exec(text);
  if (vague) {
    unit = vague[1].toLowerCase();
    rest = vague[2];
  } else if (m) {
    // A range is bought for its larger end.
    amount = readNumber(m[2] ?? m[1]);
    rest = m[3];
    // "fl oz" is the one unit of two words.
    const word = /^(fl\.?\s*oz\.?|[a-z#]+\.?)\s+(?:of\s+)?(.+)$/i.exec(rest);
    if (word && toQuantity(1, word[1]) !== null) {
      const u = word[1].replace(/\.+$/, '');
      unit = u === 'T' ? 'tbsp' : u === 't' ? 'tsp' : u.toLowerCase();
      rest = word[2];
    }
  }
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const canonical = cleanFoodName(rest)?.toLowerCase().slice(0, 80);
  if (!canonical || !/\p{L}/u.test(canonical)) return null;
  return { canonical, amount, unit, role: guessRole(canonical) ?? 'other' };
}

const answered = (item: CardItem, a: Answer | undefined): boolean => {
  if (!item.ask) return true;
  if (!a) return false;
  if (a.kind === 'skip') return true;
  if (a.kind === 'pick') return item.ask.kind === 'pick' && a.choice >= 0 && a.choice < item.ask.choices.length;
  if (a.kind === 'as_read') return item.part === 'step' ? item.text.trim() !== '' : item.line !== null || parseLine(item.text) !== null;
  // Typed words count once they say something other than what was read, and an ingredient names a food.
  if (a.text.trim() === '' || a.text.trim() === item.text.trim()) return false;
  return item.part === 'step' || parseLine(a.text) !== null;
};

/** The lines still waiting for an answer. */
export const unanswered = (read: CardRead, answers: Answers): CardItem[] => read.items.filter((i) => !answered(i, answers[i.id]));

function lineOf(item: CardItem, a: Answer | undefined): IngredientLine | null {
  if (!item.ask) return item.line;
  if (!a || a.kind === 'skip') return null;
  if (a.kind === 'pick' && item.ask.kind === 'pick') {
    const c = item.ask.choices[a.choice];
    return c && item.line ? { ...item.line, amount: c.amount, unit: c.unit } : null;
  }
  if (a.kind === 'as_read') return item.line ?? parseLine(item.text);
  if (a.kind === 'words') return answered(item, a) ? parseLine(a.text) : null;
  return null;
}

/** The ingredients that are settled: read clearly, or answered. */
export function settledLines(read: CardRead, answers: Answers): IngredientLine[] {
  return cleanLines(read.items.filter((i) => i.part === 'ingredient').flatMap((i) => lineOf(i, answers[i.id]) ?? []));
}

/** The steps that are settled, in the card's order. */
export function settledSteps(read: CardRead, answers: Answers): string[] {
  return read.items.flatMap((i) => {
    if (i.part !== 'step') return [];
    const a = answers[i.id];
    if (!i.ask || a?.kind === 'as_read') return [i.text];
    return a?.kind === 'words' && answered(i, a) ? [a.text.trim()] : [];
  });
}

/** Every ingredient line's own words, asked about or not: the allergy check sees them all. */
export const writtenWords = (read: CardRead): string[] =>
  read.items.flatMap((i) => (i.part === 'ingredient' && i.text.trim() ? [i.text] : []));

/** What was read and answered, as the draft the rest of Basket saves. `lines` replaces the ingredients once edited by hand. */
export function cardDraft(read: CardRead, answers: Answers, lines?: IngredientLine[] | null): RecipeDraft {
  const steps = cleanSteps(settledSteps(read, answers));
  const ingredients = lines ?? settledLines(read, answers);
  const name = read.name.trim().slice(0, 120);
  return {
    name,
    baseServings: read.servings,
    ingredients,
    vegSwap: ingredients.some((l) => l.role === 'meat' || l.role === 'fish') ? read.vegSwap : null,
    sourceUrl: null,
    photo: null,
    personChanges: [],
    steps,
    totalMinutes: cleanMinutes(read.totalMinutes),
    method: cookMethod(name, steps),
    makeAhead: false,
    rating: null,
    ratingCount: null,
    likes: null,
  };
}

/** A recipe typed by hand beside its photos: nothing read, nothing to check. */
export const blankCard = (servings: number, from: string | null): CardRead => ({
  name: '', from, note: null, servings: Math.min(24, Math.max(1, Math.round(servings) || 4)), servingsWritten: true, totalMinutes: null, vegSwap: null, items: [],
});

/** "Grandma’s card", "James’ card", or "The original" with no name on it. */
export function cardTitle(from: string | null): string {
  const who = from?.trim();
  if (!who) return 'The original recipe';
  // "Mom’s blue cookbook" is already a thing, not a person.
  if (/[’']s?\s|\b(?:book|cookbook|magazine|card)\b/i.test(who)) return `From ${who}`;
  return `${who}${/s$/i.test(who) ? '’' : '’s'} card`;
}

/** A meal from the family cookbook: it kept its card, or says who it is from. */
export const isFamilyRecipe = (m: { card_paths?: string[] | null; recipe_from?: string | null }): boolean =>
  (m.card_paths?.length ?? 0) > 0 || !!m.recipe_from;
