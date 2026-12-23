import { NextResponse } from 'next/server';
import { newMeter, recordSearchCalls } from '@/lib/ai/billing';
import { holdCents } from '@/lib/ai/usage';
import { NewRecipesBodySchema } from '@/lib/ai/schemas';
import { isResponse, readJson, requireHousehold, takeGate } from '@/lib/api/household-context';
import { listPeople } from '@/lib/db/queries/household';
import { listMealsBySource } from '@/lib/db/queries/meals';
import { urlKey } from '@/lib/domain/plan';
import { weekStartFor, type Day } from '@/lib/domain/weeks';
import { fakeOn } from '@/lib/fake';
import { discoverNew } from '@/lib/recipes/search/discover';
import { SourceLimitError } from '@/lib/recipes/search/provider';
import { mainsUsing, popularMains, weekOffset } from '@/lib/recipes/search/spoonacular';
import { alternate, leadsUsing, quickFirst } from '@/lib/recipes/search/using';

// One Spoonacular request, or two (6 s each), then up to three rounds of page reads (5 s each) and a few database calls.
export const maxDuration = 45;

/** Past this many, recipes that use the same few foods take turns with popular ones, so the week is not all chicken. */
const SAME_FOODS = 3;

/**
 * Plan my week's new recipes. Spoonacular only finds them (title, image, own page); each is read from its
 * own page, and saved or allergen recipes are dropped here, on the server. Only the foods asked for are sent to
 * Spoonacular, as a typed search is; nothing about people goes to it or to any page, and logs carry only an error's
 * message.
 */
export async function POST(req: Request) {
  const body = NewRecipesBodySchema.safeParse(await readJson(req));
  const ctx = await requireHousehold();
  if (isResponse(ctx)) return ctx;
  if (!body.success) return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  // No key, no search: before the gate, so nothing is held or rate-limited for a search that cannot run.
  if (!process.env.SPOONACULAR_API_KEY && !fakeOn('RECIPE_SEARCH_FAKE')) return NextResponse.json({ options: [] });
  const refused = await takeGate(ctx, holdCents('search'));
  if (refused) return refused;
  const { cuisines, want, exclude = [], foods = [], quick = 0 } = body.data;
  const { sb, household } = ctx;

  // Each Spoonacular request sent is billed, whether or not the rest then succeeded.
  const meter = newMeter();
  try {
    const [people, saved] = await Promise.all([listPeople(sb, household.id), listMealsBySource(sb, household.id)]);
    // Saved recipes, and those the phone already found or spent in this draft, are skipped before any page is read.
    const savedUrls = new Set([...saved.map((m) => urlKey(m.source_url)), ...exclude.map(urlKey)]);
    const offset = weekOffset(weekStartFor(new Date(), household.week_start as Day, household.time_zone));
    // Recipes that use what the household has come first; popular ones fill in when those are few.
    const using = foods.length > 0 ? leadsUsing(await mainsUsing({ foods, meter }), foods).filter((l) => !savedUrls.has(urlKey(l.url))) : [];
    const popular = want > SAME_FOODS || using.length <= want ? await popularMains({ cuisines, offset, meter }) : [];
    const leads = want > SAME_FOODS ? alternate(using, popular) : [...using, ...popular];
    // One quick recipe to spare, as there is one recipe to spare in all.
    const options = await discoverNew({ leads: quickFirst(leads, quick > 0 ? quick + 1 : 0), people, savedUrls, want });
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
