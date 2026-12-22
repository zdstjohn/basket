import { NextResponse } from 'next/server';
import { z } from 'zod';
import { isResponse, readJson, requireHousehold } from '@/lib/api/household-context';
import { cleanFacts, cookMethod } from '@/lib/domain/method';
import { fetchRecipePageAt, ImportError } from '@/lib/recipes/import-url';
import { takeFactsSlot } from '@/lib/recipes/facts-limit';
import { extractRecipeJsonLd } from '@/lib/recipes/jsonld';
import { refusesServers } from '@/lib/recipes/sites';
import { httpUrl, isSpoonacularUrl } from '@/lib/recipes/url';
import { refreshPrep } from '@/lib/db/queries/meals';
import type { Database } from '@/lib/db/types';

// One 8 s page fetch and a few database calls.
export const maxDuration = 20;

const BodySchema = z.object({ mealId: z.string().uuid() });

type FactColumn = 'steps' | 'total_minutes' | 'method' | 'rating' | 'rating_count';
type MealsUpdate = Database['public']['Tables']['meals']['Update'];
const FACT_ORDER: FactColumn[] = ['total_minutes', 'method', 'rating', 'rating_count', 'steps'];
const PAGE_FACTS: FactColumn[] = ['steps', 'total_minutes', 'rating', 'rating_count'];

const unavailable = () => NextResponse.json({ error: 'unavailable' }, { status: 503, headers: { 'retry-after': '60' } });

/**
 * Only the meal's own recipe page is read: a Spoonacular page, a site that refuses every server (it would only use up
 * the visit's reads), or a link that does not parse, counts as no link.
 */
function readableLink(url: string | null): string | null {
  if (!url || !httpUrl(url)) return null;
  return isSpoonacularUrl(url) || refusesServers(new URL(url).hostname) ? null : url;
}

/**
 * True for a failed read that may succeed later: a timeout, a 5xx (or the site's own 408 or 429), or no answer at all.
 * A 4xx, a blocked host, a page that is not HTML or too large, and a page that cannot be read are definite.
 */
function mayPass(e: unknown): boolean {
  if (!(e instanceof ImportError)) return false;
  if (e.code === 'timeout') return true;
  if (e.code !== 'fetch_failed') return false;
  if (e.status === undefined) return true;
  return e.status >= 500 || e.status === 408 || e.status === 429;
}

/**
 * Fills in time, steps, method and rating for a meal saved before facts were kept, by reading its own recipe page once.
 * No AI and no paid call. A value already on the meal is never replaced, even one saved while the page was read.
 * Steps are never logged: log lines are `meal facts <code>`, with the site's HTTP status and host when a read failed.
 */
export async function POST(req: Request) {
  const body = BodySchema.safeParse(await readJson(req));
  const ctx = await requireHousehold();
  if (isResponse(ctx)) return ctx;
  if (!body.success) return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  const { sb } = ctx;
  const id = body.data.mealId;

  const { data: meal, error: readError } = await sb
    .from('meals')
    .select('id, name, source_url, facts_checked_at')
    .eq('id', id)
    .maybeSingle();
  if (readError) return unavailable();
  if (!meal) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  if (meal.facts_checked_at) return NextResponse.json({ found: false });

  // Every write also needs the link to be the one that was read: a link edited mid-fetch gets none of the old page's facts.
  const sameMeal = <Q extends { eq(c: 'id' | 'source_url', v: string): Q; is(c: 'source_url', v: null): Q }>(q: Q): Q =>
    meal.source_url === null ? q.eq('id', id).is('source_url', null) : q.eq('id', id).eq('source_url', meal.source_url);

  const markChecked = async (): Promise<boolean> => {
    const { error } = await sameMeal(sb.from('meals').update({ facts_checked_at: new Date().toISOString() }));
    if (error) console.error('meal facts write_failed');
    return !error;
  };

  try {
    const url = readableLink(meal.source_url);
    let found: Pick<MealsUpdate, FactColumn> = {};
    if (url) {
      // Its own counter, not the spend guard: this route makes no paid call, but each read is a server-side fetch.
      if (!takeFactsSlot(ctx.household.id)) {
        console.error('meal facts slow_down');
        return NextResponse.json({ error: 'slow_down' }, { status: 429, headers: { 'retry-after': '600' } });
      }
      try {
        // fetchRecipePageAt never requests spoonacular.com, not even on a redirect hop (blocked_host: no facts).
        const { html } = await fetchRecipePageAt(url);
        const recipe = extractRecipeJsonLd(html, url);
        if (recipe) {
          const facts = cleanFacts({
            steps: recipe.steps,
            totalMinutes: recipe.totalMinutes,
            rating: recipe.rating,
            ratingCount: recipe.ratingCount,
          });
          // As in Task 8: the method comes from the title, then the steps; null when neither says.
          const all: Pick<MealsUpdate, FactColumn> = {
            total_minutes: facts.totalMinutes,
            method: cookMethod(meal.name, facts.steps),
            rating: facts.rating,
            rating_count: facts.ratingCount,
            steps: facts.steps,
          };
          found = Object.fromEntries(Object.entries(all).filter(([, v]) => v !== null));
        } else {
          console.error('meal facts no_recipe');
        }
      } catch (e) {
        console.error(`meal facts ${e instanceof ImportError ? `${e.code}:${e.status ?? 'none'}:${new URL(url).hostname}` : 'unreadable'}`);
        // A timeout, a server error or no connection may pass: answer "not found" without marking, so a later visit
        // reads the page again (the hourly throttle above still counts this read). `later`: other meals go first.
        if (mayPass(e)) return NextResponse.json({ found: false, later: true });
      }
    }

    const fromPage = PAGE_FACTS.some((c) => c in found);
    const cols = FACT_ORDER.filter((c) => c in found);
    // Steps or a method change what the dinner needs ahead. A list set by hand is never touched; a failure is let go,
    // as the list is worked out again the next time the meal is shown.
    const prepAfter = async (): Promise<void> => {
      if (cols.includes('steps') || cols.includes('method')) await refreshPrep(sb, id).catch(() => {});
    };
    if (cols.length > 0) {
      // One write for every fact and the check, so each open screen reloads once. It needs every written column still
      // empty; if one was filled meanwhile it matches no row, and the per-column writes below keep that value.
      let q = sameMeal(sb.from('meals').update({ ...found, facts_checked_at: new Date().toISOString() }));
      for (const col of cols) q = q.is(col, null);
      const { data: hit, error } = await q.select('id');
      if (error) {
        console.error('meal facts write_failed');
        return unavailable();
      }
      if (hit && hit.length > 0) {
        await prepAfter();
        return NextResponse.json({ found: fromPage });
      }
    }

    // One update per column, each only where that column is still empty: a value the family saved meanwhile stays.
    // Steps go last: the browser stops asking about a meal once it has steps, so a failed write before them is retried.
    for (const col of cols) {
      const { error } = await sameMeal(sb.from('meals').update({ [col]: found[col] } as MealsUpdate)).is(col, null);
      if (error) {
        console.error('meal facts write_failed');
        return unavailable();
      }
    }
    await prepAfter();
    if (!(await markChecked())) return unavailable();
    // Only what the page itself gave counts as found; a method read from the title alone does not.
    return NextResponse.json({ found: fromPage });
  } catch {
    console.error('meal facts failed');
    return unavailable();
  }
}
