import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db/types';
import { ingredientNames, mealFlags } from '@/lib/domain/flags';
import { urlKey } from '@/lib/domain/plan';
import type { Person } from '@/lib/domain/types';
import { draftMeal } from '@/lib/plan/inputs';
import type { FreshEntry } from '@/lib/plan/session';
import type { RecipeOption } from '@/lib/recipes/search/provider';
import { draftFromOption, UnreadableError, type UsageEvent } from './recipes';
import { RecipeOptionSchema } from './schemas';
import { aiGate, holdCents, recordUsage } from './usage';

export interface AsFound {
  /** A recipe just found: drafted at once. The one to `spare` never takes the place of one that was looked for. */
  add: (o: RecipeOption, spare?: boolean) => void;
  /** Nothing more is found: every draft is in, the spare last, and paid for in the books. */
  finish: () => Promise<void>;
  /** Nothing more is started. */
  stop: () => void;
}

/**
 * Turns recipes into dinners while others are still being found, each as soon as it is found and all at the same time.
 * Each draft passes the spend guard on its own, as /api/meals/draft does, and is billed whether or not it is any good.
 * One whose grocery lines hold an allergen, or a food left out this week, is dropped, and the spare takes its place.
 * Drafts end in any order, so the spare is sent after all the others: else it could take the night of the only dinner of
 * a cuisine that was picked.
 */
export function draftAsFound(opts: {
  sb: SupabaseClient<Database>;
  householdId: string;
  people: Person[];
  /** How many dinners are wanted. */
  want: number;
  /** Draft the spare as well, not only when another falls through. */
  fill: boolean;
  leftOut?: (title: string, lines: string[]) => boolean;
  onEntry: (e: FreshEntry) => void;
}): AsFound {
  const { sb, householdId, people } = opts;
  const waiting: { option: RecipeOption; spare: boolean }[] = [];
  const spares: RecipeOption[] = [];
  const last: FreshEntry[] = [];
  const books: Promise<void>[] = [];
  const drafts: Promise<void>[] = [];
  let underWay = 0;
  let kept = 0;
  let stopped = false;

  const bill = async (e: UsageEvent): Promise<void> => {
    try {
      await recordUsage(sb, householdId, 'parse', e.model, { inputTokens: e.inputTokens, outputTokens: e.outputTokens, assumed: e.assumed });
    } catch (err) {
      // Usage bookkeeping must not turn a good draft into an error, but a lost row is logged.
      console.error('draft usage bookkeeping failed', err instanceof Error ? err.message : 'unknown');
    }
  };

  const draftOne = async (found: RecipeOption, spare: boolean): Promise<void> => {
    const parsed = RecipeOptionSchema.safeParse(found);
    if (!parsed.success) return;
    const option = parsed.data;
    try {
      if ((await aiGate(sb, householdId, holdCents('draft'))) !== 'ok') {
        stopped = true; // over the cap or too fast: the next one would be refused too
        return;
      }
      const draft = await draftFromOption(option, people, { onUsage: (e) => void books.push(bill(e)) });
      const meal = draftMeal(draft, `new:${urlKey(option.url)}`);
      if (mealFlags(meal, people).some((f) => f.kind === 'allergy') || opts.leftOut?.(meal.name, ingredientNames(meal))) return;
      kept += 1;
      if (spare) last.push({ option, draft });
      else opts.onEntry({ option, draft });
    } catch (e) {
      if (!(e instanceof UnreadableError)) console.error('new recipe draft failed', e instanceof Error ? e.message : 'unknown');
    }
  };

  const next = (): void => {
    while (!stopped && kept + underWay < opts.want + (opts.fill ? 1 : 0)) {
      const one = waiting.shift();
      if (!one) return;
      underWay += 1;
      drafts.push(draftOne(one.option, one.spare).then(() => {
        underWay -= 1;
        next();
      }));
    }
  };

  return {
    add: (option, spare = false) => {
      if (spare && !opts.fill) spares.push(option);
      else waiting.push({ option, spare });
      next();
    },
    finish: async () => {
      const all = async () => {
        for (let d = drafts.shift(); d; d = drafts.shift()) await d; // one that ends may have started another
      };
      await all();
      waiting.push(...spares.splice(0).map((option) => ({ option, spare: true })));
      next();
      await all();
      last.splice(0).forEach(opts.onEntry);
      await Promise.all(books);
    },
    stop: () => {
      stopped = true;
    },
  };
}
