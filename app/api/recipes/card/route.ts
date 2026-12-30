import { NextResponse } from 'next/server';
import { z } from 'zod';
import { readCard } from '@/lib/ai/card';
import { UnreadableError, type UsageReport } from '@/lib/ai/provider';
import { holdCents, recordUsage } from '@/lib/ai/usage';
import { isResponse, readJson, requireHousehold, takeGate } from '@/lib/api/household-context';
import { MAX_PAGES } from '@/lib/cards/card';
import { listPeople } from '@/lib/db/queries/household';
import { decodedLength, MAX_IMAGE_BYTES, sniffType, type ImageMediaType } from '@/lib/photos/image-type';

// One vision call over up to four photos of handwriting.
export const maxDuration = 90;

const BodySchema = z.object({ images: z.array(z.string().min(1)).min(1).max(MAX_PAGES) });

/** Reads a recipe from photos of its card. The photos are not stored or logged here; the phone uploads them when the recipe is saved. */
export async function POST(req: Request) {
  const body = BodySchema.safeParse(await readJson(req));
  const ctx = await requireHousehold();
  if (isResponse(ctx)) return ctx;
  if (!body.success) return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  const images: { base64: string; mediaType: ImageMediaType }[] = [];
  for (const base64 of body.data.images) {
    if (decodedLength(base64) > MAX_IMAGE_BYTES) return NextResponse.json({ error: 'too_large' }, { status: 413 });
    const mediaType = sniffType(base64);
    if (!mediaType) return NextResponse.json({ error: 'bad_type' }, { status: 415 });
    images.push({ base64, mediaType });
  }
  const refused = await takeGate(ctx, holdCents('card'));
  if (refused) return refused;
  const { sb, household } = ctx;

  const usages: UsageReport[] = [];
  try {
    const people = await listPeople(sb, household.id);
    return NextResponse.json(await readCard(images, people, { onUsage: (u) => void usages.push(u) }));
  } catch (e) {
    if (e instanceof UnreadableError) return NextResponse.json({ error: 'unreadable' }, { status: 422 });
    console.error('card read failed', e instanceof Error ? e.message : 'unknown');
    return NextResponse.json({ error: 'card_failed' }, { status: 502 });
  } finally {
    for (const u of usages) {
      try {
        await recordUsage(sb, household.id, 'card', u.model, { inputTokens: u.inputTokens, outputTokens: u.outputTokens, assumed: u.assumed });
      } catch (e) {
        console.error('card usage bookkeeping failed', e instanceof Error ? e.message : 'unknown');
      }
    }
  }
}
