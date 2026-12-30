import { z } from 'zod';
import type { CookMethod, PersonChange } from '@/lib/domain/types';
import { LIKE_CHARS, MAX_AVOID, MAX_CRAVINGS } from '@/lib/domain/likes';
import { TASTES } from '@/lib/domain/tastes';
import { CUISINES, type Cuisine } from '@/lib/domain/variety';
import { MAX_STEP_CHARS, MAX_STEPS, MAX_STEPS_CHARS } from '@/lib/domain/method';

/** http(s) only: these become links other household members click. */
export const HttpUrlSchema = z
  .string()
  .max(2000)
  .refine((u) => {
    try {
      const p = new URL(u).protocol;
      return p === 'http:' || p === 'https:';
    } catch {
      return false;
    }
  }, 'must be an http(s) URL');

export const RoleSchema = z.enum([
  'meat', 'fish', 'veg_protein', 'produce', 'dairy', 'bakery', 'frozen', 'pantry', 'other',
]);

export const IngredientLineSchema = z.object({
  canonical: z.string().min(1).max(80),
  amount: z.number().positive(),
  unit: z.string().min(1).max(30),
  role: RoleSchema,
  note: z.string().max(120).optional(),
});

export const VegSwapSchema = z.object({
  canonical: z.string().min(1).max(80),
  amountPerServing: z.number().positive(),
  unit: z.string().min(1).max(30),
  role: RoleSchema,
});

/** One person's change to one food in a dinner. A swap carries the replacement food. */
export const PersonChangeSchema: z.ZodType<PersonChange> = z
  .object({
    personId: z.string().min(1).max(80),
    food: z.string().min(1).max(40),
    action: z.enum(['leave_out', 'swap']),
    swap: VegSwapSchema.optional(),
  })
  .refine((c) => c.action !== 'swap' || c.swap !== undefined, { message: 'a swap needs a swap food', path: ['swap'] });

export const CookMethodSchema = z.enum([
  'stovetop', 'oven', 'slow_cooker', 'pressure_cooker', 'grill', 'no_cook',
] satisfies readonly CookMethod[]);

const totalChars = (steps: string[]): number => steps.reduce((n, s) => n + s.length, 0);

/** Steps as the server sends them: at most 60 of at most 1,000 characters, 30,000 in all. */
export const StepsSchema = z
  .array(z.string().max(MAX_STEP_CHARS))
  .max(MAX_STEPS)
  .refine((s) => totalChars(s) <= MAX_STEPS_CHARS, 'steps are too long in all');

const CountSchema = z.number().int().min(0).max(2_147_483_647);

export const RecipeDraftSchema = z.object({
  name: z.string().min(1).max(120),
  baseServings: z.number().min(1).max(24),
  ingredients: z.array(IngredientLineSchema).min(1).max(60),
  vegSwap: VegSwapSchema.nullable(),
  sourceUrl: HttpUrlSchema.nullable(),
  photo: z
    .object({ url: HttpUrlSchema, credit: z.string().max(120), creditUrl: HttpUrlSchema })
    .nullable(),
  // Who leaves out or swaps what. Set by the person in the draft, never by a model or a recipe page.
  personChanges: z.array(PersonChangeSchema).max(60).default([]),
  // The meal's facts, from the recipe page (or the pasted text). All default, so drafts stored before them still parse.
  steps: StepsSchema.nullable().default(null),
  totalMinutes: z.number().int().min(1).max(2880).nullable().default(null),
  method: CookMethodSchema.nullable().default(null),
  makeAhead: z.boolean().default(false),
  rating: z.number().min(0).max(5).nullable().default(null),
  ratingCount: CountSchema.nullable().default(null),
  likes: CountSchema.nullable().default(null),
});
export type RecipeDraft = z.infer<typeof RecipeDraftSchema>;

/** What the model returns for an ingredient list (and, when asked, a vegetarian swap). */
export const LinesResultSchema = z.object({
  ingredients: z.array(IngredientLineSchema).min(1).max(60),
  vegSwap: VegSwapSchema.nullable(),
});

/** What the model returns for a pasted whole recipe. It is never asked for a rating, a method or anyone's changes. */
export const TextRecipeSchema = z.object({
  name: z.string().min(1).max(120),
  baseServings: z.number().min(1).max(24),
  ingredients: z.array(IngredientLineSchema).min(1).max(60),
  vegSwap: VegSwapSchema.nullable(),
  steps: z.array(z.string().max(MAX_STEP_CHARS)).max(30).nullable(),
  totalMinutes: z.number().nullable(),
});

/** The same without steps or time: the retry for a recipe too long to read with its steps. */
export const TextRecipeNoStepsSchema = TextRecipeSchema.pick({ name: true, baseServings: true, ingredients: true, vegSwap: true });

export const VegSwapResultSchema = z.object({ vegSwap: VegSwapSchema.nullable() });

export const EstimateResultSchema = z.object({
  prices: z.array(z.object({ canonical: z.string(), centsPerBase: z.number().nonnegative() })),
});

/** A recipe option as the browser sends it back when a card is picked. Never trusted. */
export const RecipeOptionSchema = z.object({
  source: z.enum(['sites', 'spoonacular']),
  url: HttpUrlSchema,
  site: z.string().max(120),
  title: z.string().min(1).max(200),
  image: HttpUrlSchema,
  rating: z.number().nullable(),
  ratingCount: z.number().nullable(),
  likes: z.number().nullable().default(null), // older open tabs do not send it
  totalMinutes: z.number().nullable(),
  servings: z.number().nullable(),
  ingredients: z.array(z.string().max(300)).max(80),
  structured: z.array(IngredientLineSchema).max(60).nullable(),
  steps: StepsSchema.default([]), // older open tabs do not send it
  taste: z.enum(TASTES).optional(),
  craving: z.string().max(LIKE_CHARS).optional(),
});

export const SearchBodySchema = z.object({
  query: z.string().trim().min(1).max(120),
  /** Ignored: search is one pool now. Older open tabs still send it. */
  source: z.enum(['sites', 'spoonacular']).optional(),
  /** "Show more": 0 is the first search, up to 4 more. */
  page: z.number().int().min(0).max(4).default(0),
});

/** Plan my week's new recipes: up to three kinds of cooking, and how many dinners are wanted. */
export const NewRecipesBodySchema = z.object({
  cuisines: z.array(z.enum(CUISINES as [Cuisine, ...Cuisine[]])).max(3),
  /** Up to a whole week, for a household with few dinners of its own. */
  want: z.number().int().min(1).max(7),
  /** How many of them are for quick nights. */
  quick: z.number().int().min(0).max(7).optional(),
  /** Recipe links (urlKey) the phone already found or spent in this draft: skipped before any page is read. */
  exclude: z.array(z.string().min(1).max(2048)).max(50).optional(),
  /** Foods the household has: recipes that use them come first. Older open tabs do not send it. */
  foods: z.array(z.string().trim().min(1).max(40)).max(3).optional(),
  /** The kinds of cooking the household picked. With any, the recipes are shared between them and `cuisines` is not used. */
  tastes: z.array(z.enum(TASTES)).max(TASTES.length).optional(),
  /** Foods or dishes wanted this week: one dinner each. */
  cravings: z.array(z.string().trim().min(1).max(LIKE_CHARS)).max(MAX_CRAVINGS).optional(),
  /** Foods or dishes left out this week. Read on our server only, never sent on. */
  avoid: z.array(z.string().trim().min(1).max(LIKE_CHARS)).max(MAX_AVOID).optional(),
  /** Send each recipe as a finished dinner, as soon as it is one. Older open tabs do not send it. */
  stream: z.boolean().optional(),
  /** With `stream`: the week has nights with nothing under them, so the one to spare is wanted too. */
  fill: z.boolean().optional(),
});

export const DraftBodySchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('option'), option: RecipeOptionSchema }),
  z.object({ mode: z.literal('text'), value: z.string().trim().min(1).max(20000) }),
]);

export const EstimatesBodySchema = z.object({
  items: z
    .array(
      z.object({
        canonical: z.string().min(1).max(80),
        qty: z.object({
          amount: z.number(),
          kind: z.enum(['mass', 'volume', 'count']),
          base: z.enum(['g', 'ml', 'each']),
          countUnit: z.string().optional(),
        }),
      }),
    )
    .max(120),
  store: z.enum(['fred_meyer', 'amazon', 'costco', 'safeway']),
});

/** Send products to the Fred Meyer cart. `quantity` is the wanted total for that product; prices come from the server's cache. */
export const CartBodySchema = z.object({
  weekId: z.string().uuid(),
  modality: z.enum(['PICKUP', 'DELIVERY']),
  lines: z
    .array(
      z.object({
        key: z.string().min(1).max(120),
        upc: z.string().regex(/^\d{13}$/),
        quantity: z.number().int().min(1).max(99),
      }),
    )
    .min(1)
    .max(150)
    .refine((l) => new Set(l.map((x) => x.upc)).size === l.length, 'each product once'),
  resend: z.boolean(),
});

/** What the model sees in a photo of a dish. */
export const DishGuessSchema = z.object({
  isFood: z.boolean(),
  dish: z.string().max(80),
  searchQuery: z.string().max(80),
  keyIngredients: z.array(z.string().max(40)).max(8),
  confidence: z.enum(['high', 'medium', 'low']),
});
export type DishGuess = z.infer<typeof DishGuessSchema>;

/** A photo (base64 JPEG, PNG or WebP; size and type are checked by the route). */
export const IdentifyBodySchema = z.object({
  image: z.string().min(1),
  /** Ignored: search is one pool now. Older open tabs still send it. */
  source: z.enum(['sites', 'spoonacular']).optional(),
});

/** Talk to Basket: the session's asks (1 to 5, each at most 500 characters after trimming). */
export const SuggestBodySchema = z.object({
  asks: z.array(z.string().trim().min(1).max(500)).min(1).max(5),
  /** Next week's first date when that is the week being planned. */
  week: z.string().max(10).nullish(),
});

/** Talk to Basket: the model's answer, read leniently; cleanIdeas narrows it. */
export const SuggestAnswerSchema = z.object({
  ideas: z
    .array(
      z.discriminatedUnion('kind', [
        z.object({ kind: z.literal('favorite'), mealId: z.string().min(1).max(64), why: z.string().max(160) }),
        z.object({ kind: z.literal('new'), title: z.string().min(1).max(120), why: z.string().max(160) }),
      ]),
    )
    .max(8),
});

/** A photo of the fridge (base64 JPEG, PNG or WebP; size and type are checked by the route). */
export const FridgeBodySchema = z.object({ image: z.string().min(1) });
