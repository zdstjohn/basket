import 'server-only';
import type { z } from 'zod';
import type { IngredientLine, MealFacts, Person } from '@/lib/domain/types';
import { cleanFacts, cookMethod } from '@/lib/domain/method';
import { cleanFoodName, cleanLines } from '@/lib/domain/food-name';
import { eatsRole } from '@/lib/domain/portions';
import { fetchRecipePage } from '@/lib/recipes/import-url';
import { extractRecipeJsonLd } from '@/lib/recipes/jsonld';
import { isSpoonacularUrl } from '@/lib/recipes/url';
import { searchRecipes } from '@/lib/recipes/search';
import type { RecipeOption, SearchMeter } from '@/lib/recipes/search/provider';
import { generateStructured, UnreadableError, type UsageReport } from './provider';
import {
  LinesResultSchema, RecipeDraftSchema, TextRecipeNoStepsSchema, TextRecipeSchema, VegSwapResultSchema, type RecipeDraft,
} from './schemas';
import type { GateResult } from './usage';

export { UnreadableError } from './provider';

export interface UsageEvent {
  kind: 'parse';
  model: string;
  inputTokens: number;
  outputTokens: number;
  assumed?: boolean;
}

export interface DraftOptions {
  /** Called once per model call. */
  onUsage?: (e: UsageEvent) => void;
  /** Counts the Brave requests the photo lookup sends; the caller bills them. */
  meter?: SearchMeter;
  /**
   * The spend guard for a second paid call (the pasted-text retry without steps). The route passes one that
   * takes the same hold as the first call. Without it there is no retry.
   */
  gate?: () => Promise<GateResult>;
}

/** The gate refused the retry: the route answers as it answers any refused gate. */
export class GateRefusedError extends Error {
  constructor(public readonly result: Exclude<GateResult, 'ok'>) {
    super('gate_refused');
    this.name = 'GateRefusedError';
  }
}

const MAX_TEXT = 20_000;
const MAX_LINES = 60;

const LINES_RULES =
  'You turn recipe ingredient text into structured grocery lines for a family meal planner. ' +
  'canonical: the plain grocery name, lowercase, singular-free of brands and prep words ("boneless chicken thighs", "yellow onion"). ' +
  'The canonical is always the food itself, never how it is cut or served: "125 g pancetta, cut into strips" is "pancetta" ' +
  '(note "cut into strips"), "some parmesan to serve" is "parmesan". Never use "into strips", "thinly sliced" or "to serve" as a canonical. ' +
  'amount and unit: the quantity as written for the whole recipe; use unit "each" for countable things. ' +
  'role: meat, fish, veg_protein (beans, tofu, lentils), produce, dairy, bakery, frozen, pantry or other. ' +
  'Put prep notes ("diced") in note. Skip optional garnishes. ' +
  'Keep water only when it has a measured amount (canonical "water", role pantry, its temperature in note): the cook needs it. ' +
  'Keep words that make it a different food to buy: smoked, canned, dried, cooked, condensed ("smoked salmon", "canned tuna", "dried basil").';
const NO_STEPS = 'Never include cooking steps.';
const SYSTEM = `${LINES_RULES} ${NO_STEPS}`;

const doesNotEatMeat = (people: Person[]): boolean =>
  people.some((p) => !eatsRole(p.diet, 'meat') || !eatsRole(p.diet, 'fish'));

const hasMeatOrFish = (lines: IngredientLine[]): boolean =>
  lines.some((l) => l.role === 'meat' || l.role === 'fish');

/** A recipe page's facts, cleaned, with the cooking method read from its title and steps. */
function pageFacts(
  title: string, raw: { steps: unknown; totalMinutes: unknown; rating: unknown; ratingCount: unknown; likes: unknown },
): MealFacts {
  const facts = cleanFacts(raw);
  return { ...facts, method: cookMethod(title, facts.steps) };
}

/**
 * The facts a draft keeps from a search option. Spoonacular's terms allow storing only its id, title and image, so
 * its steps, minutes and likes are shown on the card while browsing but never carried into a saved meal; its
 * method comes from the title alone.
 */
function optionFacts(option: RecipeOption): MealFacts {
  if (option.source === 'spoonacular') {
    return { ...cleanFacts({}), method: cookMethod(option.title, null) };
  }
  return pageFacts(option.title, option);
}

const clampServings = (n: number | null): number => Math.min(24, Math.max(1, Math.round(n ?? 4)));

function swapRule(wanted: boolean): string {
  return wanted
    ? 'Someone in the household does not eat meat or fish. If any ingredient is meat or fish, set vegSwap to ONE vegetarian protein that replaces it for that person (canonical, amountPerServing for one serving, unit, role "veg_protein"); otherwise null.'
    : 'Set vegSwap to null.';
}

type Report = (e: UsageEvent) => void;

/** The model's own words are checked in code: a swap named only by prep words is no swap. */
function cleanSwap(swap: RecipeDraft['vegSwap']): RecipeDraft['vegSwap'] {
  if (!swap) return swap;
  const canonical = cleanFoodName(swap.canonical);
  return canonical === null ? null : { ...swap, canonical };
}

const parseReporter = (report: Report | undefined) => (u: UsageReport) => report?.({ kind: 'parse', ...u });

async function linesFromStrings(
  strings: string[], wantSwap: boolean, report: Report | undefined,
): Promise<{ ingredients: IngredientLine[]; vegSwap: RecipeDraft['vegSwap'] }> {
  if (strings.length === 0) throw new UnreadableError();
  const r = await generateStructured({
    task: 'lines',
    schema: LinesResultSchema,
    system: `${SYSTEM} ${swapRule(wantSwap)}`,
    prompt: strings.slice(0, MAX_LINES).join('\n'),
    onUsage: parseReporter(report),
  });
  return { ingredients: cleanLines(r.object.ingredients), vegSwap: cleanSwap(r.object.vegSwap) };
}

async function swapForLines(
  lines: IngredientLine[], report: Report | undefined,
): Promise<RecipeDraft['vegSwap']> {
  const r = await generateStructured({
    task: 'vegswap',
    schema: VegSwapResultSchema,
    system: `You suggest a vegetarian swap for a family meal planner. ${swapRule(true)}`,
    prompt: lines.map((l) => `${l.amount} ${l.unit} ${l.canonical} (${l.role})`).join('\n'),
    onUsage: parseReporter(report),
  });
  return cleanSwap(r.object.vegSwap);
}

async function build(
  input: { name: string; servings: number | null; strings: string[]; structured: IngredientLine[] | null;
    sourceUrl: string; photo: RecipeDraft['photo']; facts: MealFacts },
  people: Person[],
  report: Report | undefined,
): Promise<RecipeDraft> {
  const wantSwap = doesNotEatMeat(people);
  let ingredients: IngredientLine[];
  let vegSwap: RecipeDraft['vegSwap'] = null;
  if (input.structured && input.structured.length > 0) {
    ingredients = cleanLines(input.structured.slice(0, MAX_LINES));
    if (ingredients.length === 0) throw new UnreadableError();
    if (wantSwap && hasMeatOrFish(ingredients)) {
      // A failed swap call (usage is already reported) must not lose the draft: the UI has a "no swap yet" state.
      vegSwap = await swapForLines(ingredients, report).catch(() => null);
    }
  } else {
    const r = await linesFromStrings(input.strings, wantSwap, report);
    ingredients = r.ingredients;
    if (ingredients.length === 0) throw new UnreadableError();
    vegSwap = wantSwap && hasMeatOrFish(ingredients) ? r.vegSwap : null;
  }
  const parsed = RecipeDraftSchema.safeParse({
    name: input.name,
    baseServings: clampServings(input.servings),
    ingredients,
    vegSwap,
    sourceUrl: input.sourceUrl,
    photo: input.photo,
    ...input.facts,
  });
  if (!parsed.success) throw new UnreadableError();
  return parsed.data;
}

/** A chosen search result becomes a draft meal: structured lines, a vegetarian swap if needed, its photo. */
export async function draftFromOption(
  option: RecipeOption, people: Person[], opts: DraftOptions = {},
): Promise<RecipeDraft> {
  return build(
    {
      name: option.title,
      servings: option.servings,
      strings: option.ingredients,
      structured: option.structured,
      sourceUrl: option.url,
      photo: { url: option.image, credit: option.site, creditUrl: option.url },
      facts: optionFacts(option),
    },
    people,
    opts.onUsage,
  );
}

type TextRecipe = z.infer<typeof TextRecipeSchema>;

/** A pasted recipe with its names checked in code; one that is left with no food is unreadable. */
function tidyRecipe(r: TextRecipe): TextRecipe {
  const ingredients = cleanLines(r.ingredients);
  if (ingredients.length === 0) throw new UnreadableError();
  return { ...r, ingredients, vegSwap: cleanSwap(r.vegSwap) };
}

/**
 * A pasted whole recipe, read with its steps. A long recipe can run past the output limit; then it is read once
 * more without them, behind its own gate (a second paid call). Both calls report their usage.
 */
async function readPastedRecipe(value: string, wantSwap: boolean, opts: DraftOptions): Promise<TextRecipe> {
  try {
    const r = await generateStructured({
      task: 'text',
      schema: TextRecipeSchema,
      system:
        `${LINES_RULES} The user pastes a whole recipe. Return name, baseServings (how many it serves, 4 if unstated), ` +
        `ingredients, the cooking steps as steps (at most 30, one string each, shortened if long) and totalMinutes ` +
        `if the recipe says, else null. ${swapRule(wantSwap)}`,
      prompt: value,
      onUsage: parseReporter(opts.onUsage),
    });
    return r.object;
  } catch (e) {
    if (!(e instanceof UnreadableError) || !opts.gate) throw e;
  }
  const gate = await opts.gate();
  if (gate !== 'ok') throw new GateRefusedError(gate);
  const r = await generateStructured({
    task: 'text_nosteps',
    schema: TextRecipeNoStepsSchema,
    system:
      `${SYSTEM} The user pastes a whole recipe. Return name, baseServings (how many it serves, 4 if unstated), ` +
      `ingredients. Do not copy the cooking steps. ${swapRule(wantSwap)}`,
    prompt: value,
    onUsage: parseReporter(opts.onUsage),
  });
  return { ...r.object, steps: null, totalMinutes: null };
}

/** A pasted recipe, or a recipe URL (a value starting with "http"). */
export async function draftFromText(
  text: string, people: Person[], opts: DraftOptions = {},
): Promise<RecipeDraft> {
  const value = text.trim().slice(0, MAX_TEXT);
  let draft: RecipeDraft;

  if (/^https?:\/\//i.test(value)) {
    let finalUrl = value;
    const html = await fetchRecipePage(value, {
      onFinalUrl: (u) => {
        finalUrl = u;
      },
    });
    const recipe = extractRecipeJsonLd(html, value);
    if (!recipe || !recipe.name) throw new UnreadableError();
    let host = value;
    try {
      host = new URL(value).hostname.replace(/^www\./, '');
    } catch {
      /* fetchRecipePage already validated it */
    }
    draft = await build(
      {
        name: recipe.name,
        servings: recipe.servings,
        strings: recipe.ingredients,
        structured: null,
        sourceUrl: value,
        photo: recipe.image ? { url: recipe.image, credit: host, creditUrl: value } : null,
        // A Spoonacular page is kept as its id, title and image only, as a search option from it is (optionFacts):
        // a link pasted from there, or one that redirected there (judged by the address finally read).
        facts: isSpoonacularUrl(value) || isSpoonacularUrl(finalUrl)
          ? { ...cleanFacts({}), method: cookMethod(recipe.name, null) }
          : pageFacts(recipe.name, { ...recipe, likes: null }),
      },
      people,
      opts.onUsage,
    );
  } else {
    const wantSwap = doesNotEatMeat(people);
    const r = tidyRecipe(await readPastedRecipe(value, wantSwap, opts));
    // The model is never asked for a rating, a count, likes, a method or anyone's changes: code sets them.
    const facts = cleanFacts({ steps: r.steps, totalMinutes: r.totalMinutes });
    draft = {
      name: r.name,
      baseServings: r.baseServings,
      ingredients: r.ingredients,
      vegSwap: wantSwap && hasMeatOrFish(r.ingredients) ? r.vegSwap : null,
      sourceUrl: null,
      photo: null,
      personChanges: [],
      ...facts,
      method: cookMethod(r.name, facts.steps),
      makeAhead: false,
      rating: null,
      ratingCount: null,
      likes: null,
    };
  }

  if (!draft.photo) {
    try {
      const found = await searchRecipes(draft.name, opts.meter);
      const first = found.options[0];
      if (first) draft.photo = { url: first.image, credit: first.site, creditUrl: first.url };
    } catch {
      // A missing photo is fine; the meal can still be saved.
    }
  }
  return draft;
}
