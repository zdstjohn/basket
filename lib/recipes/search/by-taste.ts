import 'server-only';
import { shareOut, takeTurns, type Taste } from '@/lib/domain/tastes';
import { urlKey } from '@/lib/domain/plan';
import type { Person } from '@/lib/domain/types';
import { discoverNew, type LookUp } from './discover';
import { SourceLimitError, type RecipeOption, type SearchMeter } from './provider';
import { knownDish } from './same-dish';
import { tasteMains, weekTurn } from './spoonacular';
import { leadsUsing, quickFirst } from './using';

/**
 * New recipes from the kinds of cooking the household picked, shared evenly. Each taste is searched and read on its own,
 * all at once, so one that Spoonacular lists most of cannot crowd out the rest, and one that fails leaves the others.
 * Every taste brings one to spare; the answer takes turns between them, at most `want + 1`, each saying its taste.
 */
export async function discoverByTaste(opts: {
  tastes: Taste[];
  people: Person[];
  savedUrls: Set<string>;
  want: number;
  quick: number;
  foods: string[];
  weekStart: string;
  meter?: SearchMeter;
  lookUp?: LookUp;
  drops?: Record<string, number>;
}): Promise<{ options: RecipeOption[]; leads: number }> {
  const { people, savedUrls, want, foods, drops, lookUp } = opts;
  const turn = weekTurn(opts.weekStart);
  const shares = shareOut(opts.tastes, want, turn);
  const quickEach = opts.quick > 0 ? Math.ceil((opts.quick + 1) / shares.length) : 0;
  let leadCount = 0;
  const found = await Promise.allSettled(shares.map(async (share) => {
    const mains = await tasteMains({ taste: share.taste, turn, meter: opts.meter });
    leadCount += mains.length;
    // The ones that use what the household has come first; the rest keep their order.
    const using = foods.length > 0 ? leadsUsing(mains, foods) : [];
    const leads = quickFirst([...using, ...mains.filter((l) => !using.includes(l))], quickEach);
    const options = await discoverNew({ leads, people, savedUrls, want: share.want, drops, lookUp });
    return options.map((o): RecipeOption => ({ ...o, taste: share.taste }));
  }));
  const lists = found.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
  if (lists.length === 0) {
    const why = found.flatMap((r) => (r.status === 'rejected' ? [r.reason as unknown] : []));
    if (why.length > 0) throw why.find((e) => e instanceof SourceLimitError) ?? why[0];
  }
  // Two tastes can find the same dish: it is kept once.
  const options: RecipeOption[] = [];
  for (const o of takeTurns(lists)) {
    if (options.length > want) break;
    if (options.some((x) => urlKey(x.url) === urlKey(o.url)) || knownDish(o.title, options.map((x) => x.title), [])) continue;
    options.push(o);
  }
  return { options, leads: leadCount };
}
