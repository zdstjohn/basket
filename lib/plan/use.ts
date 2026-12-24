// "Use this week": the one place Plan my week writes. Named add…, not use…, so the hooks lint rule never mistakes it
// for a hook. Every drafted dinner is checked again against people and meals read fresh at the tap, a new recipe is
// saved at most once, and the week is written by one insert that never replaces a planned dinner.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { RecipeDraft } from '@/lib/ai/schemas';
import { listPeople } from '@/lib/db/queries/household';
import { getMeals, listMealsBySource, saveMeal, toMeal } from '@/lib/db/queries/meals';
import { AddUnfinishedError, addWeekMeals, type AddResult } from '@/lib/db/queries/plan';
import { listWeekMeals } from '@/lib/db/queries/weeks';
import type { MealRow } from '@/lib/db/rows';
import type { Database } from '@/lib/db/types';
import { mealFlags } from '@/lib/domain/flags';
import { cookedNights } from '@/lib/domain/leftovers';
import { urlKey, type KidPick, type Night } from '@/lib/domain/plan';
import type { Meal, Person } from '@/lib/domain/types';
import { dinnerDate, type Day } from '@/lib/domain/weeks';
import { draftMeal } from './inputs';
import { pickedBy } from './kids';

type Sb = SupabaseClient<Database>;

export interface AddDraftResult extends AddResult {
  /** Drafted nights left out for good: gone by, a dinner deleted or changed since, or already cooked on another night. */
  dropped: Day[];
  /** New-recipe nights whose save failed. Never "left open": the add throws a SaveFailedError carrying them. */
  failed: Day[];
}

/**
 * Use did not finish, after some nights may have gone in: a new recipe didn't save (its nights are in `failed`), or
 * the week insert went in but its read-back did not finish (`failed` is empty). `result.added` holds every row this
 * call inserted, so they are said and can be undone; the rest stay in the draft so the person can Use again for just
 * those. A write failure always reaches the person.
 */
export class SaveFailedError extends Error {
  constructor(
    readonly result: AddDraftResult,
    message = 'A new recipe didn’t save',
  ) {
    super(message);
    this.name = 'SaveFailedError';
  }
}

type DraftNight = Extract<Night, { kind: 'draft' }>;

const NEW = 'new:';
/** A new recipe's link key, from its meal id (`new:${urlKey(url)}`). */
const keyOf = (mealId: string): string => mealId.slice(NEW.length);
const flagged = (meal: Meal, people: Person[]): boolean => mealFlags(meal, people).some((f) => f.kind === 'allergy');

export async function addDraftToWeek(
  sb: Sb,
  o: {
    householdId: string;
    weekId: string;
    weekStart: string;
    today: string;
    slot: string;
    nights: Night[];
    /** The kids' picks, by the ids the draft uses. */
    picks?: KidPick[];
    /** By new-recipe id (`new:${urlKey(url)}`). */
    fresh: ReadonlyMap<string, RecipeDraft>;
    /** Link key → saved meal id. Mutated: a recipe saved here is recorded, so a retry never saves it twice. */
    savedByUrl: Record<string, string>;
    onSaved?: (url: string, mealId: string) => void;
  },
): Promise<AddDraftResult> {
  const dropped: Day[] = [];
  const failed: Day[] = [];

  // 1. A night already gone by is never written.
  const live: DraftNight[] = [];
  for (const n of o.nights) {
    if (n.kind !== 'draft') continue;
    if (dinnerDate(o.weekStart, n.day) < o.today) dropped.push(n.day);
    else live.push(n);
  }
  const saved = live.filter((n) => !n.isNew);
  const news = live.filter((n) => n.isNew);

  // 2. Fresh reads, in parallel: people, the drafted saved meals and any copy this phone saved before, the week as it
  //    is now, and (only with a new recipe) the household's links. A failed read fails the add: nothing is written on
  //    old data.
  const remembered = news.flatMap((n) => o.savedByUrl[keyOf(n.mealId)] ?? []);
  const ids = [...new Set([...saved.map((n) => n.mealId), ...remembered])];
  const [people, rows, sources, weekRows] = await Promise.all([
    listPeople(sb, o.householdId),
    getMeals(sb, ids),
    news.length > 0 ? listMealsBySource(sb, o.householdId) : Promise.resolve([]),
    listWeekMeals(sb, o.weekId),
  ]);
  // A household always has someone: no people read back is a failed read, so the allergy check never passes by default.
  if (people.length === 0) throw new Error('No people read back');
  const byId = new Map<string, MealRow>(rows.map((r) => [r.id, r]));
  // A dinner already cooked on another night of this week (planned on the other phone, say) is not planned twice, so
  // the list never buys it twice. A leftovers night is not cooked; a regular counts too: it lands once a week at most.
  // The same dinner on the same night is the insert's to say ("already planned").
  const cooked = cookedNights(weekRows.filter((r) => r.slot === o.slot));
  const onOtherNight = (mealId: string, day: Day): boolean => cooked.some((r) => r.meal_id === mealId && r.day !== day);

  // A copy saved on the other phone (or by an earlier try) is reused by its link, any spelling. One more read for
  // those rows, so they are checked like the rest.
  const sourceFor = (key: string): string | undefined => sources.find((s) => urlKey(s.source_url) === key)?.id;
  const more = news.flatMap((n) => {
    const id = sourceFor(keyOf(n.mealId));
    return id && !byId.has(id) ? [id] : [];
  });
  if (more.length > 0) for (const r of await getMeals(sb, [...new Set(more)])) byId.set(r.id, r);

  const write = new Map<Day, string>();

  // Saved meals: deleted since, or with an allergy flag for anyone as they are now, are left out.
  for (const n of saved) {
    const r = byId.get(n.mealId);
    if (!r || flagged(toMeal(r), people) || onOtherNight(r.id, n.day)) dropped.push(n.day);
    else write.set(n.day, r.id);
  }

  // 3. New recipes, in order: checked on the draft, then reused by link, or saved once (never as a favorite).
  for (const n of news) {
    const key = keyOf(n.mealId);
    const draft = o.fresh.get(n.mealId);
    if (!draft || flagged(draftMeal(draft, n.mealId), people)) {
      dropped.push(n.day);
      continue;
    }
    const known = [o.savedByUrl[key], sourceFor(key)].find((id): id is string => !!id && byId.has(id));
    if (known && onOtherNight(known, n.day)) {
      dropped.push(n.day);
      continue;
    }
    let r: MealRow | undefined = known ? byId.get(known) : undefined;
    if (!r) {
      try {
        r = await saveMeal(sb, o.householdId, { ...draft, isFavorite: false });
      } catch (e) {
        console.error('plan: a new recipe did not save', e instanceof Error ? e.message : String(e));
        failed.push(n.day);
        continue;
      }
      // Known from here on: the same recipe on another night is reused, never saved twice in one call.
      byId.set(r.id, r);
    }
    if (o.savedByUrl[key] !== r.id) {
      o.savedByUrl[key] = r.id;
      o.onSaved?.(key, r.id);
    }
    // The copy as saved (maybe changed on the other phone) is checked too.
    if (flagged(toMeal(r), people)) dropped.push(n.day);
    else write.set(n.day, r.id);
  }

  // 4. One insert for every night left. It never replaces; its error reaches the caller.
  const order = (d: Day): number => o.nights.findIndex((n) => n.day === d);
  const finish = (result: AddResult): AddDraftResult => ({
    ...result,
    dropped: dropped.sort((a, b) => order(a) - order(b)),
    failed: failed.sort((a, b) => order(a) - order(b)),
  });
  // Whose pick each night is, by the draft's own ids; someone taken off the household since is no longer named.
  const whose = (day: Day): string | null => {
    const id = pickedBy(o.picks, live.find((n) => n.day === day)?.mealId ?? '');
    return people.some((p) => p.id === id) ? id : null;
  };
  let result: AddResult;
  try {
    result = await addWeekMeals(sb, {
      householdId: o.householdId,
      weekId: o.weekId,
      slot: o.slot,
      rows: [...write].sort(([a], [b]) => order(a) - order(b)).map(([day, mealId]) => ({ day, mealId, pickedBy: whose(day) })),
    });
  } catch (e) {
    // Rows went in before the read-back failed: they are said, with Undo, and a retry adds the rest (M2).
    if (e instanceof AddUnfinishedError) throw new SaveFailedError(finish(e.result), e.message);
    throw e;
  }
  const out = finish(result);
  if (failed.length > 0) throw new SaveFailedError(out);
  return out;
}
