import { NextResponse } from 'next/server';
import { z } from 'zod';
import { isResponse, readJson, requireHousehold } from '@/lib/api/household-context';
import { cleanFacts, cookMethod } from '@/lib/domain/method';
import { fetchRecipePage, ImportError } from '@/lib/recipes/import-url';
import { extractRecipeJsonLd } from '@/lib/recipes/jsonld';
import type { Database } from '@/lib/db/types';

// One 8 s page fetch and a few database calls.
export const maxDuration = 20;

const BodySchema = z.object({ mealId: z.string().uuid() });

type FactColumn = 'steps' | 'total_minutes' | 'method' | 'rating' | 'rating_count';
type MealsUpdate = Database['public']['Tables']['meals']['Update'];

const unavailable = () => NextResponse.json({ error: 'unavailable' }, { status: 503, headers: { 'retry-after': '60' } });

/** Only the meal's own recipe page is read: a Spoonacular page (or a link that does not parse) counts as no link. */
function readableLink(url: string | null): string | null {
  if (!url) return null;
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/\.$/, '');
    return host === 'spoonacular.com' || host.endsWith('.spoonacular.com') ? null : url;
  } catch {
    return null;
  }
}

/**
 * Fills in time, steps, method and rating for a meal saved before facts were kept, by reading its own recipe page once.
 * No AI and no paid call. A value already on the meal is never replaced, even one saved while the page was read.
 * Steps are never logged: log lines are `meal facts <status>` only.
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

  const markChecked = async (): Promise<boolean> => {
    const { error } = await sb.from('meals').update({ facts_checked_at: new Date().toISOString() }).eq('id', id);
    if (error) console.error('meal facts write_failed');
    return !error;
  };

  try {
    const url = readableLink(meal.source_url);
    let found: Pick<MealsUpdate, FactColumn> = {};
    if (url) {
      try {
        const html = await fetchRecipePage(url);
        const recipe = extractRecipeJsonLd(html, url);
        if (recipe) {
          const facts = cleanFacts({
            steps: recipe.steps,
            totalMinutes: recipe.totalMinutes,
            rating: recipe.rating,
            ratingCount: recipe.ratingCount,
          });
          const all: Pick<MealsUpdate, FactColumn> = {
            steps: facts.steps,
            total_minutes: facts.totalMinutes,
            method: cookMethod(meal.name, facts.steps),
            rating: facts.rating,
            rating_count: facts.ratingCount,
          };
          found = Object.fromEntries(Object.entries(all).filter(([, v]) => v !== null));
        } else {
          console.error('meal facts no_recipe');
        }
      } catch (e) {
        console.error(`meal facts ${e instanceof ImportError ? e.code : 'unreadable'}`);
      }
    }

    // One update per column, each only where that column is still empty: a value the family saved meanwhile stays.
    for (const col of Object.keys(found) as FactColumn[]) {
      const { error } = await sb
        .from('meals')
        .update({ [col]: found[col] } as MealsUpdate)
        .eq('id', id)
        .is(col, null);
      if (error) {
        console.error('meal facts write_failed');
        return unavailable();
      }
    }
    if (!(await markChecked())) return unavailable();
    return NextResponse.json({ found: Object.keys(found).length > 0 });
  } catch {
    console.error('meal facts failed');
    return unavailable();
  }
}
