import { NextResponse } from 'next/server';
import { newMeter, recordSearchCalls } from '@/lib/ai/billing';
import { holdCents } from '@/lib/ai/usage';
import { NewRecipesBodySchema } from '@/lib/ai/schemas';
import { isResponse, readJson, requireHousehold, takeGate } from '@/lib/api/household-context';
import { listPeople } from '@/lib/db/queries/household';
import { listMealsBySource } from '@/lib/db/queries/meals';
import { urlKey } from '@/lib/domain/plan';
import { isLeftOut, picked } from '@/lib/domain/likes';
import { weekStartFor, type Day } from '@/lib/domain/weeks';
import { fakeOn } from '@/lib/fake';
import { discoverByTaste } from '@/lib/recipes/search/by-taste';
import { findDish } from '@/lib/recipes/search';
import { discoverNew, type LookUp } from '@/lib/recipes/search/discover';
import { SourceLimitError, type RecipeOption } from '@/lib/recipes/search/provider';
import { mainsUsing, popularMains, weekOffset, type Lead } from '@/lib/recipes/search/spoonacular';
import { alternate, leadsUsing, quickFirst } from '@/lib/recipes/search/using';

// One Spoonacular request, or two (6 s each; for picked tastes, one or two each at the same time), then up to three rounds of page reads (5 s each), a round of dishes looked
// up on the web (10 s), and a few database calls.
export const maxDuration = 45;

/** Past this many, recipes that use the same few foods take turns with popular ones, so the week is not all chicken. */
const SAME_FOODS = 3;

/**
 * Plan my week's new recipes. Spoonacular only finds them (title, image, own page); each is read from its
 * own page, and saved or allergen recipes are dropped here, on the server. A dish whose page cannot be read is looked up
 * by name on the web, where a typed search finds its recipes. Only the foods, cravings and cuisines asked for are sent to
 * Spoonacular and only a dish's name to the web search; nothing about people, nor what was left out this week, goes to
 * them or to any page, and logs carry only an error's message, or a site and why its page gave no recipe.
 */
export async function POST(req: Request) {
  const body = NewRecipesBodySchema.safeParse(await readJson(req));
  const ctx = await requireHousehold();
  if (isResponse(ctx)) return ctx;
  if (!body.success) return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  // No key, no search: before the gate, so nothing is held or rate-limited for a search that cannot run.
  if (!process.env.SPOONACULAR_API_KEY && !fakeOn('RECIPE_SEARCH_FAKE')) return NextResponse.json({ options: [] });
  const refused = await takeGate(ctx, holdCents('newRecipes'));
  if (refused) return refused;
  const { cuisines, want, exclude = [], foods = [], quick = 0, tastes = [], cravings = [], avoid = [] } = body.data;
  const { sb, household } = ctx;

  // Each Spoonacular request sent is billed, whether or not the rest then succeeded.
  const meter = newMeter();
  try {
    const [people, saved] = await Promise.all([listPeople(sb, household.id), listMealsBySource(sb, household.id)]);
    // Saved recipes, and those the phone already found or spent in this draft, are skipped before any page is read.
    const savedUrls = new Set([...saved.map((m) => urlKey(m.source_url)), ...exclude.map(urlKey)]);
    const weekStart = weekStartFor(new Date(), household.week_start as Day, household.time_zone);
    const drops: Record<string, number> = {};
    // A week that comes back short says why: how many leads there were, and which sites gave no recipe.
    const report = (options: RecipeOption[], leads: number): void => {
      if (options.length < want || Object.keys(drops).length > 0) {
        console.info('new recipes drops', JSON.stringify({ want, leads, kept: options.length, drops }));
      }
    };
    const lookUp: LookUp = (title, o) => findDish(title, { ...o, meter, drops });
    // What was left out this week is checked here, by name and ingredients: it is never sent on.
    const leftOut = avoid.length > 0 ? (title: string, lines: string[]) => isLeftOut(avoid, title, lines) : undefined;
    const offset = weekOffset(weekStart);
    /** From the household's usual cooking. Recipes that use what it has come first; popular ones fill in when those are few. */
    const usual = async (): Promise<Lead[]> => {
      const using = foods.length > 0 ? leadsUsing(await mainsUsing({ foods, meter }), foods).filter((l) => !savedUrls.has(urlKey(l.url))) : [];
      const popular = want > SAME_FOODS || using.length <= want ? await popularMains({ cuisines, offset, meter }) : [];
      return want > SAME_FOODS ? alternate(using, popular) : [...using, ...popular];
    };
    if (picked({ tastes, cravings })) {
      const { options, leads } = await discoverByTaste({
        tastes, cravings, people, savedUrls, want, quick, foods, weekStart, meter, lookUp, leftOut, drops, usual,
      });
      report(options, leads);
      return NextResponse.json({ options });
    }
    const leads = await usual();
    // One quick recipe to spare, as there is one recipe to spare in all.
    const options = await discoverNew({ leads: quickFirst(leads, quick > 0 ? quick + 1 : 0), people, savedUrls, want, drops, lookUp, leftOut });
    report(options, leads.length);
    return NextResponse.json({ options });
  } catch (e) {
    if (e instanceof SourceLimitError) return NextResponse.json({ error: 'source_limit' }, { status: 429 });
    console.error('new recipes failed', e instanceof Error ? e.message : 'unknown');
    return NextResponse.json({ error: 'search_failed' }, { status: 502 });
  } finally {
    try {
      await recordSearchCalls(sb, household.id, meter);
    } catch (e) {
      console.error('new recipes bookkeeping failed', e instanceof Error ? e.message : 'unknown');
    }
  }
}
