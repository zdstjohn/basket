import type { Quantity } from "@/lib/domain/types";
import { countUnitWord, formatQuantity, noteOf } from "@/lib/domain/units";

/**
 * Straight quotes and apostrophes become curly; `3-4` gets an en dash; `...` becomes one character.
 * For the app's own UI copy only: never run it on user text, dates or phone numbers (`555-1234` would read as a range),
 * and a leading apostrophe ("'90s") comes out as an opening quote.
 */
export function curly(text: string): string {
  return text
    .replace(/\.\.\./g, "…")
    .replace(/(\d)-(\d)/g, "$1–$2")
    .replace(/(^|[\s([{—–])"/g, "$1“")
    .replace(/"/g, "”")
    .replace(/(^|[\s([{—–“])'/g, "$1‘")
    .replace(/'/g, "’");
}

const shown = (n: number): string => String(Math.round(n * 10) / 10);

/** "1 serving", "3.8 servings": the wording follows the number as shown, so 1.04 reads "1 serving". */
export function servingsText(n: number): string {
  const text = shown(n);
  return `${text} ${text === "1" ? "serving" : "servings"}`;
}

const NUMBERS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
const numberWord = (n: number): string => NUMBERS[n] ?? String(n);

/** Who a recipe's amounts are for: "For your family of five", or the servings when a night was changed or one person lives here. */
export function amountsFor(people: number, servings: number, usual = true): string {
  return usual && people > 1 ? `For your family of ${numberWord(people)}` : `Scaled to ${servingsText(servings)}`;
}

const G_PER_OZ = 28.349523125;
const G_PER_LB = 453.59237;
const ML_PER_TSP = 4.92892159;
const ML_PER_TBSP = 14.78676478;
const ML_PER_CUP = 236.5882365;
const ML_PER_GALLON = 3785.411784;

const GLYPHS: [number, string][] = [
  [0.25, "¼"], [0.5, "½"], [0.75, "¾"], [1 / 3, "⅓"], [2 / 3, "⅔"],
];

export interface QuantityParts {
  lead: string;
  built: string | null;
  rest: string;
}

/** The unit and size that `formatQuantity` would pick, as a number plus the words after it. */
function pick(q: Quantity): { value: number; unit: string; plural: boolean } | null {
  if (q.kind === "mass") {
    return q.amount < G_PER_LB
      ? { value: q.amount / G_PER_OZ, unit: "oz", plural: false }
      : { value: q.amount / G_PER_LB, unit: "lb", plural: false };
  }
  if (q.kind === "volume") {
    // A quarter cup up to a cup reads better in cups when it lands on ¼ ⅓ ½ ⅔ ¾ (formatQuantity says 8 tbsp).
    const cups = q.amount / ML_PER_CUP;
    if (cups >= 0.23 && GLYPHS.some(([target]) => Math.abs(cups - target) <= 0.02)) {
      return { value: cups, unit: "cup", plural: true };
    }
    const steps: [string, number, boolean][] = [
      ["gallon", ML_PER_GALLON, true],
      ["cup", ML_PER_CUP, true],
      ["tbsp", ML_PER_TBSP, false],
    ];
    for (const [unit, ml, plural] of steps) if (q.amount >= ml) return { value: q.amount / ml, unit, plural };
    return { value: q.amount / ML_PER_TSP, unit: "tsp", plural: false };
  }
  if (!q.countUnit) return { value: q.amount, unit: "", plural: false };
  const u = q.countUnit;
  return { value: q.amount, unit: u, plural: true };
}

const plain = (n: number): string => n.toFixed(1).replace(/\.0$/, "");

function pluralize(unit: string, value: number): string {
  return countUnitWord(unit, value > 1);
}

/**
 * A quantity split for display: `lead` is plain text (a whole number, a fraction glyph or both),
 * `built` is a built fraction like "1/8" that wants `.bk-qty`, `rest` is the unit with its leading space.
 * Snaps from the unrounded amount. Anything it cannot snap reads as `formatQuantity` writes it.
 */
export function quantityParts(q: Quantity): QuantityParts {
  const note = noteOf(q);
  if (note !== null) return { lead: note, built: null, rest: "" };
  const p = pick(q);
  if (!p) return fallback(q);
  const { value } = p;
  if (!Number.isFinite(value) || value < 0) return fallback(q);
  const whole = Math.floor(value + 1e-9);
  const frac = value - whole;
  const unitWords = (n: number): string => {
    if (!p.unit) return "";
    // Mass and volume units that never take an "s" (oz, lb, tsp, tbsp) stay as they are; cups and gallons pluralize.
    if (p.plural && (q.kind === "volume" || q.kind === "count")) return ` ${pluralize(p.unit, n)}`;
    return ` ${p.unit}`;
  };

  if (frac < 0.02 || frac > 0.98) {
    const w = frac > 0.98 ? whole + 1 : whole;
    if (w === 0) return fallback(q); // never "0 can" or "0 tsp"
    const text = String(w);
    if (q.kind === "count" && !q.countUnit) return { lead: text, built: null, rest: "" };
    return { lead: text, built: null, rest: unitWords(w) };
  }
  for (const [target, glyph] of GLYPHS) {
    if (Math.abs(frac - target) <= 0.02) {
      return { lead: `${whole > 0 ? whole : ""}${glyph}`, built: null, rest: unitWords(value) };
    }
  }
  for (const eighth of [1, 3, 5, 7]) {
    if (Math.abs(frac - eighth / 8) <= 0.01) {
      return {
        lead: whole > 0 ? `${whole} ` : "",
        built: `${eighth}/8`,
        rest: unitWords(value),
      };
    }
  }
  const shown = plain(value);
  return { lead: shown, built: null, rest: unitWords(Number(shown)) };
}

function fallback(q: Quantity): QuantityParts {
  return { lead: formatQuantity(q), built: null, rest: "" };
}

/** "milk", "milk and eggs", "milk, eggs and 3 more". */
export function someNames(names: string[]): string {
  if (names.length <= 2) return names.join(" and ");
  return `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`;
}
