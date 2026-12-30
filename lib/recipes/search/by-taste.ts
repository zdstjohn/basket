import 'server-only';
import { isOf } from '@/lib/domain/likes';
import { shareOut, takeTurns, type Taste } from '@/lib/domain/tastes';
import { urlKey } from '@/lib/domain/plan';
import type { Person } from '@/lib/domain/types';
import { finder, type Finder, type LookUp } from './discover';
import { SourceLimitError, type RecipeOption, type SearchMeter } from './provider';
import { knownDish } from './same-dish';
import { cravingMains, tasteMains, weekTurn, type Lead } from './spoonacular';
import { leadsUsing, quickFirst } from './using';

/** This many dishes that really are the craving: no need for the looser matches. */
const ENOUGH_REAL = 3;

/**
 * New recipes from what the household said it likes: one dinner for each craving, and the rest shared evenly between
 * the kinds of cooking picked. Each is searched and read on its own, all at once, so a cuisine Spoonacular lists most of
 * cannot crowd out the rest, and one that fails leaves the others, which then find what it did not. A dish two searches
 * find is kept once. The answer has the cravings first, then takes turns between the tastes, `want` and one to spare,
 * each saying what it was found for; `onFound` gets each one as soon as it is found, and whether it is the one to spare.
 * With cravings and no taste, `usual` finds the rest as before.
 */
export async function discoverByTaste(opts: {
  tastes: Taste[];
  cravings?: string[];
  people: Person[];
  savedUrls: Set<string>;
  want: number;
  quick: number;
  foods: string[];
  weekStart: string;
  meter?: SearchMeter;
  lookUp?: LookUp;
  leftOut?: (title: string, lines: string[]) => boolean;
  drops?: Record<string, number>;
  usual?: () => Promise<Lead[]>;
  onFound?: (o: RecipeOption, spare: boolean) => void;
}): Promise<{ options: RecipeOption[]; leads: number }> {
  const { tastes, people, savedUrls, want, drops, lookUp, leftOut, meter } = opts;
  const turn = weekTurn(opts.weekStart);
  const cravings = (opts.cravings ?? []).slice(0, want);
  const left = want - cravings.length;
  const shares = shareOut(tastes, left, turn);
  // The first of the smallest shares brings the one to spare.
  const sparing = [...shares].sort((a, b) => a.want - b.want)[0];
  const searches = shares.length + cravings.length;
  const quickEach = opts.quick > 0 && searches > 0 ? Math.ceil((opts.quick + 1) / searches) : 0;
  let leadCount = 0;

  // Two searches can find the same dish: the first to have it keeps it, and the other goes on looking.
  const all: RecipeOption[] = [];
  const taken = (title: string): boolean => knownDish(title, all.map((x) => x.title), []);
  const search = (mains: Lead[], into: RecipeOption[], label: (o: RecipeOption) => RecipeOption, share = Infinity): Finder => {
    leadCount += mains.length;
    // The ones that use what the household has come first; the rest keep their order.
    const using = opts.foods.length > 0 ? leadsUsing(mains, opts.foods) : [];
    const leads = quickFirst([...using, ...mains.filter((l) => !using.includes(l))], quickEach);
    const take = (found: RecipeOption): boolean => {
      if (all.some((x) => urlKey(x.url) === urlKey(found.url)) || taken(found.title)) return false;
      const o = label(found);
      all.push(o);
      into.push(o);
      opts.onFound?.(o, into.length === share + 1);
      return true;
    };
    return finder({ leads, people, savedUrls, drops, lookUp, leftOut, take, taken });
  };

  const craved = cravings.map(() => [] as RecipeOption[]);
  const shared: RecipeOption[][] = [];
  const more: Finder[] = [];
  const forCraving = async (food: string, into: RecipeOption[]): Promise<void> => {
    const mains = await cravingMains({ food, tastes, meter });
    const label = (o: RecipeOption): RecipeOption => {
      const taste = mains.find((l) => l.title === o.title)?.tastes?.[0];
      return { ...o, ...(taste ? { taste } : {}), ...(isOf(food, o.title, o.ingredients) ? { craving: food } : {}) };
    };
    // Spoonacular matches loosely: the dishes that really are it come first, and only those are said to be.
    const real = mains.filter((l) => isOf(food, l.title, l.ingredients));
    await search(real, into, label).find(1);
    if (into.length === 0 && real.length < ENOUGH_REAL) await search(mains.filter((l) => !real.includes(l)), into, label).find(1);
  };
  /** One kind of cooking (or the usual) and its share of the dinners, with one to `spare` or none. */
  const forShare = async (mains: Promise<Lead[]>, n: number, spare: 0 | 1, taste?: Taste): Promise<void> => {
    const into: RecipeOption[] = [];
    shared.push(into);
    const f = search(await mains, into, (o) => (taste ? { ...o, taste } : o), spare ? n : undefined);
    more.push(f);
    await f.find(n + spare);
  };

  const found = await Promise.allSettled([
    ...cravings.map((food, i) => forCraving(food, craved[i])),
    ...shares.map((s) => forShare(tasteMains({ taste: s.taste, turn, meter }), s.want, s === sparing ? 1 : 0, s.taste)),
    ...(tastes.length === 0 && opts.usual && left > 0 ? [forShare(opts.usual(), left, 1)] : []),
  ]);
  const why = found.flatMap((r) => (r.status === 'rejected' ? [r.reason as unknown] : []));
  if (why.length === found.length && why.length > 0) throw why.find((e) => e instanceof SourceLimitError) ?? why[0];

  // A search that came up short leaves its dinners to the others, until none of them finds any more.
  for (let before = -1; all.length < want && all.length > before;) {
    before = all.length;
    const missing = want - all.length;
    await Promise.all(more.slice(0, missing).map((f, i) => f.find(Math.ceil((missing - i) / Math.min(missing, more.length)))));
  }
  return { options: [...craved.flat(), ...takeTurns(shared)].slice(0, want + 1), leads: leadCount };
}
