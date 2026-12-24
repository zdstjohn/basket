import { NextResponse } from 'next/server';
import { generateStructured, type UsageReport } from '@/lib/ai/provider';
import { SuggestAnswerSchema, SuggestBodySchema } from '@/lib/ai/schemas';
import { holdCents, recordUsage } from '@/lib/ai/usage';
import { isResponse, readJson, requireHousehold, takeGate } from '@/lib/api/household-context';
import { listPeople } from '@/lib/db/queries/household';
import { getMeals, listFavorites } from '@/lib/db/queries/meals';
import { findWeek, listWeekMeals } from '@/lib/db/queries/weeks';
import { weekStartFor, type Day } from '@/lib/domain/weeks';
import { cleanIdeas } from '@/lib/suggest/ideas';
import { suggestPrompt } from '@/lib/suggest/prompt';

// The model call may take its full 30 s; the rest is for the reads before it and for recording what it cost after.
export const maxDuration = 60;

/**
 * Talk to Basket: the session's asks in, 3 to 5 dinner ideas out (spec 2026-12-15-talk-to-basket-design.md).
 * Only text reaches here; the browser turned any speech into text. Reads the family with the user's session (RLS),
 * makes one model call under the spend gate, and keeps only favorites that are the household's.
 */
export async function POST(req: Request) {
  const body = SuggestBodySchema.safeParse(await readJson(req));
  const ctx = await requireHousehold();
  if (isResponse(ctx)) return ctx;
  if (!body.success) return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  const refused = await takeGate(ctx, holdCents('suggest'));
  if (refused) return refused;
  const { sb, household } = ctx;

  const usage: UsageReport[] = [];
  try {
    const weekStart = weekStartFor(new Date(), household.week_start as Day, household.time_zone);
    const [people, favorites, week] = await Promise.all([
      listPeople(sb, household.id),
      listFavorites(sb, household.id),
      findWeek(sb, household.id, weekStart),
    ]);
    const weekMeals = week ? await listWeekMeals(sb, week.id) : [];
    const plannedIds = [...new Set(weekMeals.map((m) => m.meal_id).filter((id): id is string => !!id))];
    const planned = (await getMeals(sb, plannedIds)).map((m) => m.name);
    const { system, prompt } = suggestPrompt({
      asks: body.data.asks,
      people,
      favorites: favorites.filter((f) => !f.is_side).map((f) => ({ id: f.id, name: f.name })),
      planned,
      budgetDollars: household.budget_cents / 100,
    });
    const { object } = await generateStructured({
      task: 'suggest',
      schema: SuggestAnswerSchema,
      system,
      prompt,
      onUsage: (u) => void usage.push(u),
    });
    return NextResponse.json({ ideas: cleanIdeas(object.ideas, new Set(favorites.map((f) => f.id))) });
  } catch (e) {
    // Never the asks: only what went wrong.
    console.error('meal suggest failed', e instanceof Error ? e.message : 'unknown');
    return NextResponse.json({ error: 'suggest_failed' }, { status: 502 });
  } finally {
    for (const u of usage) {
      try {
        await recordUsage(sb, household.id, 'parse', u.model, {
          inputTokens: u.inputTokens, outputTokens: u.outputTokens, assumed: u.assumed,
        });
      } catch (err) {
        console.error('suggest usage bookkeeping failed', err instanceof Error ? err.message : 'unknown');
      }
    }
  }
}
