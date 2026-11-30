import { NextResponse } from 'next/server';
import { draftFromOption, draftFromText, GateRefusedError, UnreadableError, type UsageEvent } from '@/lib/ai/recipes';
import { DraftBodySchema } from '@/lib/ai/schemas';
import { newMeter, recordSearchCalls } from '@/lib/ai/billing';
import { aiGate, holdCents, recordUsage } from '@/lib/ai/usage';
import { gateResponse, isResponse, readJson, requireHousehold, takeGate } from '@/lib/api/household-context';
import { listPeople } from '@/lib/db/queries/household';
import { ImportError } from '@/lib/recipes/import-url';

export async function POST(req: Request) {
  const body = DraftBodySchema.safeParse(await readJson(req));
  const ctx = await requireHousehold();
  if (isResponse(ctx)) return ctx;
  if (!body.success) return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  const hold = holdCents('draft');
  const refused = await takeGate(ctx, hold);
  if (refused) return refused;
  const { sb, household } = ctx;
  // A second paid call (the pasted-text retry without steps) takes its own hold, the same as the first.
  const gate = () => aiGate(sb, household.id, hold);

  const events: UsageEvent[] = [];
  const onUsage = (e: UsageEvent) => void events.push(e);
  const meter = newMeter();
  try {
    const people = await listPeople(sb, household.id);
    const draft =
      body.data.mode === 'option'
        ? await draftFromOption(body.data.option, people, { onUsage, meter })
        : await draftFromText(body.data.value, people, {
            onUsage,
            meter,
            gate,
            source: household.recipe_source === 'spoonacular' ? 'spoonacular' : 'sites',
          });
    return NextResponse.json(draft);
  } catch (e) {
    if (e instanceof ImportError) return NextResponse.json({ error: e.code }, { status: 422 });
    if (e instanceof UnreadableError) return NextResponse.json({ error: 'unreadable' }, { status: 422 });
    if (e instanceof GateRefusedError) return gateResponse(e.result) ?? NextResponse.json({ error: 'forbidden' }, { status: 403 });
    console.error('meal draft failed', e instanceof Error ? e.message : 'unknown');
    return NextResponse.json({ error: 'draft_failed' }, { status: 500 });
  } finally {
    // Every model call and every paid search request costs money, even when the draft then failed.
    for (const e of events) {
      try {
        await recordUsage(sb, household.id, 'parse', e.model, {
          inputTokens: e.inputTokens, outputTokens: e.outputTokens, assumed: e.assumed,
        });
      } catch (err) {
        // Usage bookkeeping must not turn a good draft into an error, but a lost row is logged.
        console.error('draft usage bookkeeping failed', err instanceof Error ? err.message : 'unknown');
      }
    }
    try {
      await recordSearchCalls(sb, household.id, meter);
    } catch (err) {
      console.error('draft search bookkeeping failed', err instanceof Error ? err.message : 'unknown');
    }
  }
}
