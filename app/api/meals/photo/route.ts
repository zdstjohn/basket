import { NextResponse } from 'next/server';
import { z } from 'zod';
import { isResponse, readJson, requireHousehold } from '@/lib/api/household-context';
import { isSmall } from '@/lib/photos/plate';
import { makePreview } from '@/lib/photos/preview';
import { takePreviewSlot } from '@/lib/photos/preview-limit';
import { fetchPublicBytes, fetchRecipePageAt, ImportError } from '@/lib/recipes/import-url';
import { takeFactsSlot } from '@/lib/recipes/facts-limit';
import { extractRecipeJsonLd } from '@/lib/recipes/jsonld';
import { refusesServers, siteForHost } from '@/lib/recipes/sites';
import { httpUrl, isSpoonacularUrl } from '@/lib/recipes/url';

// An 8 s page, a 5 s photo, up to 10 s of image work and a few database calls.
export const maxDuration = 30;

const BodySchema = z.object({ mealId: z.string().uuid() });

const unavailable = () => NextResponse.json({ error: 'unavailable' }, { status: 503, headers: { 'retry-after': '60' } });
const slowDown = () => NextResponse.json({ error: 'slow_down' }, { status: 429, headers: { 'retry-after': '600' } });
const kept = () => NextResponse.json({ better: false });

/**
 * A dinner found through Spoonacular was saved with Spoonacular's small copy of its photo (636 px wide at best). This reads
 * the dinner's own recipe page and takes the page's photo when it is wider. A photo from anywhere else, or one the family
 * took, is never touched. No AI and no paid call.
 */
export async function POST(req: Request) {
  const body = BodySchema.safeParse(await readJson(req));
  const ctx = await requireHousehold();
  if (isResponse(ctx)) return ctx;
  if (!body.success) return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  const { sb } = ctx;
  const id = body.data.mealId;

  const { data: meal, error } = await sb.from('meals').select('id, source_url, photo_path, photo_url, photo_width').eq('id', id).maybeSingle();
  if (error) return unavailable();
  if (!meal) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  const { source_url: link, photo_url: old, photo_width: width } = meal;
  if (meal.photo_path || !old || !isSpoonacularUrl(old) || !isSmall(width)) return kept();
  if (!link || !httpUrl(link) || isSpoonacularUrl(link) || refusesServers(new URL(link).hostname)) return kept();
  if (!takeFactsSlot(ctx.household.id) || !takePreviewSlot(ctx.household.id)) return slowDown();

  try {
    const { html, finalUrl } = await fetchRecipePageAt(link);
    const image = extractRecipeJsonLd(html, finalUrl)?.image;
    if (!image || isSpoonacularUrl(image)) return kept();
    const found = await makePreview(await fetchPublicBytes(image));
    if (found.width <= (width ?? 0)) return kept();
    const host = new URL(finalUrl).hostname;
    // Only while both the photo and the link are the ones that were read: a change made meanwhile stays.
    const { data, error: failed } = await sb
      .from('meals')
      .update({
        photo_url: image,
        photo_preview: found.preview,
        photo_width: found.width,
        photo_credit: siteForHost(host)?.name ?? host.replace(/^www\./, ''),
        photo_credit_url: finalUrl,
      })
      .eq('id', id)
      .eq('photo_url', old)
      .eq('source_url', link)
      .is('photo_path', null)
      .select('id');
    if (failed) return unavailable();
    return NextResponse.json({ better: (data ?? []).length > 0 });
  } catch (e) {
    console.error(`meal photo ${e instanceof ImportError ? `${e.code}:${e.status ?? 'none'}` : 'unreadable'}`);
    return kept();
  }
}
