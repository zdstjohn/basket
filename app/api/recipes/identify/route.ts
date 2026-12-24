import { NextResponse } from 'next/server';
import { identifyDish, UnreadableError } from '@/lib/ai/identify';
import type { UsageReport } from '@/lib/ai/provider';
import { IdentifyBodySchema } from '@/lib/ai/schemas';
import { newMeter, recordSearchCalls } from '@/lib/ai/billing';
import { holdCents, recordUsage } from '@/lib/ai/usage';
import { isResponse, readJson, requireHousehold, takeGate } from '@/lib/api/household-context';
import { decodedLength, MAX_IMAGE_BYTES, sniffType } from '@/lib/photos/image-type';
import { searchRecipes } from '@/lib/recipes/search';
import { SourceLimitError } from '@/lib/recipes/search/provider';

// Model time plus two searches can pass the platform default.
export const maxDuration = 60;

/** The photo is read once and dropped: never stored, never logged. */
export async function POST(req: Request) {
  const body = IdentifyBodySchema.safeParse(await readJson(req));
  const ctx = await requireHousehold();
  if (isResponse(ctx)) return ctx;
  if (!body.success) return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  const { image } = body.data;
  const { sb, household } = ctx;

  if (decodedLength(image) > MAX_IMAGE_BYTES) return NextResponse.json({ error: 'too_large' }, { status: 413 });
  const mediaType = sniffType(image);
  if (!mediaType) return NextResponse.json({ error: 'bad_type' }, { status: 415 });
  const refused = await takeGate(ctx, holdCents('identify'));
  if (refused) return refused;

  const usages: UsageReport[] = [];
  const meter = newMeter();
  try {
    const guess = await identifyDish({ base64: image, mediaType }, { onUsage: (u) => void usages.push(u) });
    if (!guess.isFood || !guess.searchQuery.trim()) {
      return NextResponse.json({ guess: { ...guess, isFood: false }, options: [] });
    }
    const query = guess.searchQuery.trim();
    let found = await searchRecipes(query, meter);
    // A long query can find nothing: try once more with just its first three words.
    const shorter = query.split(/\s+/).slice(0, 3).join(' ');
    if (found.options.length === 0 && shorter !== query) {
      found = await searchRecipes(shorter, meter);
    }
    return NextResponse.json({ guess, ...found });
  } catch (e) {
    if (e instanceof UnreadableError) return NextResponse.json({ error: 'unreadable' }, { status: 422 });
    if (e instanceof SourceLimitError) return NextResponse.json({ error: 'source_limit' }, { status: 429 });
    console.error('identify failed', e instanceof Error ? e.message : 'unknown');
    return NextResponse.json({ error: 'identify_failed' }, { status: 502 });
  } finally {
    // Every model call costs money, even one whose answer was unusable or whose search then failed.
    try {
      for (const u of usages) {
        await recordUsage(sb, household.id, 'identify', u.model, {
          inputTokens: u.inputTokens, outputTokens: u.outputTokens, assumed: u.assumed,
        });
      }
      // Bill each paid search request that was sent (Brave, Spoonacular), even when the search then failed.
      await recordSearchCalls(sb, household.id, meter);
    } catch (e) {
      console.error('identify bookkeeping failed', e instanceof Error ? e.message : 'unknown');
    }
  }
}
