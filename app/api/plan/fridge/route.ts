import { NextResponse } from 'next/server';
import { seeFridge } from '@/lib/ai/fridge';
import { UnreadableError, type UsageReport } from '@/lib/ai/provider';
import { FridgeBodySchema } from '@/lib/ai/schemas';
import { holdCents, recordUsage } from '@/lib/ai/usage';
import { isResponse, readJson, requireHousehold, takeGate } from '@/lib/api/household-context';
import { decodedLength, MAX_IMAGE_BYTES, sniffType } from '@/lib/photos/image-type';

export const maxDuration = 45;

/** The foods in a photo of the fridge, for the person to check. The photo is read once and dropped: never stored, never logged. */
export async function POST(req: Request) {
  const body = FridgeBodySchema.safeParse(await readJson(req));
  const ctx = await requireHousehold();
  if (isResponse(ctx)) return ctx;
  if (!body.success) return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  const { image } = body.data;
  const { sb, household } = ctx;

  if (decodedLength(image) > MAX_IMAGE_BYTES) return NextResponse.json({ error: 'too_large' }, { status: 413 });
  const mediaType = sniffType(image);
  if (!mediaType) return NextResponse.json({ error: 'bad_type' }, { status: 415 });
  const refused = await takeGate(ctx, holdCents('fridge'));
  if (refused) return refused;

  const usages: UsageReport[] = [];
  try {
    return NextResponse.json(await seeFridge({ base64: image, mediaType }, { onUsage: (u) => void usages.push(u) }));
  } catch (e) {
    if (e instanceof UnreadableError) return NextResponse.json({ error: 'unreadable' }, { status: 422 });
    console.error('fridge failed', e instanceof Error ? e.message : 'unknown');
    return NextResponse.json({ error: 'fridge_failed' }, { status: 502 });
  } finally {
    // A model call costs money even when its answer was unusable. Counted with the other photo reads.
    try {
      for (const u of usages) {
        await recordUsage(sb, household.id, 'identify', u.model, {
          inputTokens: u.inputTokens, outputTokens: u.outputTokens, assumed: u.assumed,
        });
      }
    } catch (e) {
      console.error('fridge bookkeeping failed', e instanceof Error ? e.message : 'unknown');
    }
  }
}
