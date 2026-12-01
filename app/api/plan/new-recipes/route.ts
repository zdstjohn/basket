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
import { popularMains, weekOffset } from '@/lib/recipes/search/spoonacular';

// One Spoonacular request (6 s), then up to four page reads, two at a time (5 s each), and a few database calls.
export const maxDuration = 30;

/**
 * Plan my week's new recipes. Spoonacular only finds them (title, image, own page); each is read from its
 * own page, and saved or allergen recipes are dropped here, on the server. Nothing about the family is sent
 * to Spoonacular or any page, and logs carry only an error's message.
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
  const { cuisines, want, exclude = [] } = body.data;
  const { sb, household } = ctx;

  // Each Spoonacular request sent is billed, whether or not the rest then succeeded.
  const meter = newMeter();
  try {
    const [people, saved] = await Promise.all([listPeople(sb, household.id), listMealsBySource(sb, household.id)]);
    // Saved recipes, and those the phone already found or spent in this draft, are skipped before any page is read.
    const savedUrls = new Set([...saved.map((m) => urlKey(m.source_url)), ...exclude.map(urlKey)]);
    const offset = weekOffset(weekStartFor(new Date(), household.week_start as Day, household.time_zone));
    const leads = await popularMains({ cuisines, offset, meter });
    const options = await discoverNew({ leads, people, savedUrls, want });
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
