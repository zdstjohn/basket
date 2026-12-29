import 'server-only';
import { isOf } from '@/lib/domain/likes';
import { shareOut, takeTurns, type Taste } from '@/lib/domain/tastes';
import { urlKey } from '@/lib/domain/plan';
import type { Person } from '@/lib/domain/types';
import { discoverNew, type LookUp } from './discover';
import { SourceLimitError, type RecipeOption, type SearchMeter } from './provider';
import { knownDish } from './same-dish';
import { cravingMains, tasteMains, weekTurn, type Lead } from './spoonacular';
import { leadsUsing, quickFirst } from './using';

/** This many dishes that really are the craving: no need for the looser matches. */
const ENOUGH_REAL = 3;

/**
 * New recipes from what the household said it likes: one dinner for each craving, and the rest shared evenly between
 * the kinds of cooking picked. Each is searched and read on its own, all at once, so a cuisine Spoonacular lists most of
 * cannot crowd out the rest, and one that fails leaves the others. Every taste brings one to spare; the answer has the
 * cravings first, then takes turns between the tastes, at most `want + 1`, each saying what it was found for.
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
}): Promise<{ options: RecipeOption[]; leads: number }> {
  const { tastes, people, savedUrls, want, drops, lookUp, leftOut, meter } = opts;
  const turn = weekTurn(opts.weekStart);
  const cravings = (opts.cravings ?? []).slice(0, want);
  const left = want - cravings.length;
  const shares = shareOut(tastes, left, turn);
  const searches = shares.length + cravings.length;
  const quickEach = opts.quick > 0 && searches > 0 ? Math.ceil((opts.quick + 1) / searches) : 0;
  let leadCount = 0;

  const read = (mains: Lead[], n: number): Promise<RecipeOption[]> => {
    leadCount += mains.length;
    // The ones that use what the household has come first; the rest keep their order.
    const using = opts.foods.length > 0 ? leadsUsing(mains, opts.foods) : [];
    const leads = quickFirst([...using, ...mains.filter((l) => !using.includes(l))], quickEach);
    return discoverNew({ leads, people, savedUrls, want: n, drops, lookUp, leftOut });
  };
  const craved = cravings.map(async (food) => {
    const mains = await cravingMains({ food, tastes, meter });
    // Spoonacular matches loosely: the dishes that really are it come first, and only those are said to be.
    const real = mains.filter((l) => isOf(food, l.title, l.ingredients));
    const options = await read(real.length >= ENOUGH_REAL ? real : [...real, ...mains.filter((l) => !real.includes(l))], 1);
    const best = options.find((o) => isOf(food, o.title, o.ingredients)) ?? options[0];
    if (!best) return [];
    const taste = mains.find((l) => l.title === best.title)?.tastes?.[0];
    return [{ ...best, ...(taste ? { taste } : {}), ...(isOf(food, best.title, best.ingredients) ? { craving: food } : {}) }];
  });
  const shared = shares.map(async (s) =>
    (await read(await tasteMains({ taste: s.taste, turn, meter }), s.want)).map((o): RecipeOption => ({ ...o, taste: s.taste })));
  const rest = tastes.length === 0 && opts.usual && left > 0 ? [opts.usual().then((mains) => read(mains, left))] : [];

  const found = await Promise.allSettled([...craved, ...shared, ...rest]);
  const why = found.flatMap((r) => (r.status === 'rejected' ? [r.reason as unknown] : []));
  if (why.length === found.length && why.length > 0) throw why.find((e) => e instanceof SourceLimitError) ?? why[0];
  const lists = found.map((r) => (r.status === 'fulfilled' ? r.value : []));

  // Two searches can find the same dish: it is kept once.
  const options: RecipeOption[] = [];
  for (const o of [...lists.slice(0, cravings.length).flat(), ...takeTurns(lists.slice(cravings.length))]) {
    if (options.length > want) break;
    if (options.some((x) => urlKey(x.url) === urlKey(o.url)) || knownDish(o.title, options.map((x) => x.title), [])) continue;
    options.push(o);
  }
  return { options, leads: leadCount };
}
