import { NextResponse } from 'next/server';
import { newMeter, recordSearchCalls } from '@/lib/ai/billing';
import { draftAsFound } from '@/lib/ai/draft-as-found';
import { holdCents } from '@/lib/ai/usage';
import { NewRecipesBodySchema } from '@/lib/ai/schemas';
import { isResponse, readJson, requireHousehold, takeGate } from '@/lib/api/household-context';
import { listPeople } from '@/lib/db/queries/household';
import { listMealsBySource } from '@/lib/db/queries/meals';
import { urlKey } from '@/lib/domain/plan';
import { isLeftOut, picked } from '@/lib/domain/likes';
import type { Person } from '@/lib/domain/types';
import { weekStartFor, type Day } from '@/lib/domain/weeks';
import { fakeOn } from '@/lib/fake';
import { FILLING_MS } from '@/lib/plan/session';
import { discoverByTaste } from '@/lib/recipes/search/by-taste';
import { findDish } from '@/lib/recipes/search';
import { discoverNew, type LookUp } from '@/lib/recipes/search/discover';
import { SourceLimitError, type RecipeOption } from '@/lib/recipes/search/provider';
import { mainsUsing, popularMains, weekOffset, type Lead } from '@/lib/recipes/search/spoonacular';
import { alternate, leadsUsing, quickFirst } from '@/lib/recipes/search/using';

// The search (a Spoonacular request or two of 6 s, page reads of 5 s, web searches until 15 s in), with the recipes
// drafted by the model beside it. No draft (30 s at most) starts after the phone has given up (45 s).
export const maxDuration = 75;

/** Past this many, recipes that use the same few foods take turns with popular ones, so the week is not all chicken. */
const SAME_FOODS = 3;

/**
 * Plan my week's new recipes. Spoonacular only finds them (title, image, own page); each is read from its
 * own page, and saved or allergen recipes are dropped here, on the server. A dish whose page cannot be read is looked up
 * by name on the web, where a typed search finds its recipes. Only the foods, cravings and cuisines asked for are sent to
 * Spoonacular and only a dish's name to the web search; nothing about people, nor what was left out this week, goes to
 * them or to any page, and logs carry only an error's message, how long it took, or a site and why its page gave no recipe.
 *
 * With `stream`, each recipe is also turned into a dinner here, the moment it is found, and sent as soon as it is ready:
 * one line of JSON each (`{ option, draft }`). `fill` asks for the one to spare too, which comes last. The answer starts with the first
 * dinner, so a search that fails is still a 402, 429 or 502. Older open tabs do not send it, and get `{ options }`.
 */
export async function POST(req: Request) {
  const body = NewRecipesBodySchema.safeParse(await readJson(req));
  const ctx = await requireHousehold();
  if (isResponse(ctx)) return ctx;
  if (!body.success) return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  // No key, no search: before the gate, so nothing is held or rate-limited for a search that cannot run.
  if (!process.env.SPOONACULAR_API_KEY && !fakeOn('RECIPE_SEARCH_FAKE')) return NextResponse.json({ options: [] });
  const { cuisines, want, exclude = [], foods = [], quick = 0, tastes = [], cravings = [], avoid = [], stream = false, fill = false } = body.data;
  const { sb, household } = ctx;
  const started = Date.now();
  // Our own database, read beside the gate: only what is paid for waits for its answer.
  const reads = Promise.all([listPeople(sb, household.id), listMealsBySource(sb, household.id)]);
  reads.catch(() => {}); // a refusal answers first
  const refused = await takeGate(ctx, holdCents('newRecipes'));
  if (refused) return refused;

  // Each Spoonacular request sent is billed, whether or not the rest then succeeded.
  const meter = newMeter();
  const bill = async (): Promise<void> => {
    try {
      await recordSearchCalls(sb, household.id, meter);
    } catch (e) {
      console.error('new recipes bookkeeping failed', e instanceof Error ? e.message : 'unknown');
    }
  };
  // What was left out this week is checked here, by name and ingredients: it is never sent on.
  const leftOut = avoid.length > 0 ? (title: string, lines: string[]) => isLeftOut(avoid, title, lines) : undefined;

  /** The search, billed when it ends. */
  const search = async (people: Person[], saved: { source_url: string }[], onFound?: (o: RecipeOption, spare: boolean) => void): Promise<RecipeOption[]> => {
    try {
      // Saved recipes, and those the phone already found or spent in this draft, are skipped before any page is read.
      const savedUrls = new Set([...saved.map((m) => urlKey(m.source_url)), ...exclude.map(urlKey)]);
      const weekStart = weekStartFor(new Date(), household.week_start as Day, household.time_zone);
      const drops: Record<string, number> = {};
      const lookUp: LookUp = (title, o) => findDish(title, { ...o, meter, drops });
      const offset = weekOffset(weekStart);
      /** From the household's usual cooking. Recipes that use what it has come first; popular ones fill in when those are few. */
      const usual = async (): Promise<Lead[]> => {
        const using = foods.length > 0 ? leadsUsing(await mainsUsing({ foods, meter }), foods).filter((l) => !savedUrls.has(urlKey(l.url))) : [];
        const popular = want > SAME_FOODS || using.length <= want ? await popularMains({ cuisines, offset, meter }) : [];
        return want > SAME_FOODS ? alternate(using, popular) : [...using, ...popular];
      };
      const byTaste = async () => discoverByTaste({
        tastes, cravings, people, savedUrls, want, quick, foods, weekStart, meter, lookUp, leftOut, drops, usual, onFound,
      });
      const asUsual = async () => {
        const leads = await usual();
        let found = 0;
        const take = (o: RecipeOption): boolean => {
          found += 1;
          onFound?.(o, found > want);
          return true;
        };
        // One quick recipe to spare, as there is one recipe to spare in all.
        const options = await discoverNew({ leads: quickFirst(leads, quick > 0 ? quick + 1 : 0), people, savedUrls, want, drops, lookUp, leftOut, take });
        return { options, leads: leads.length };
      };
      const { options, leads } = await (picked({ tastes, cravings }) ? byTaste() : asUsual());
      // A week that comes back short says why: how many leads there were, and which sites gave no recipe.
      if (options.length < want || Object.keys(drops).length > 0) {
        console.info('new recipes drops', JSON.stringify({ want, leads, kept: options.length, drops }));
      }
      return options;
    } finally {
      await bill();
    }
  };

  try {
    const [people, saved] = await reads;
    if (!stream) return NextResponse.json({ options: await search(people, saved) });

    const encoder = new TextEncoder();
    const times = { want, found: 0, drafted: 0, searchMs: 0, firstMs: 0, totalMs: 0 };
    const since = () => Date.now() - started;
    /** Where the dinners go: nowhere once the phone has hung up. */
    const phone: { line: ReadableStreamDefaultController<Uint8Array> | null } = { line: null };
    let begin = () => {};
    const begun = new Promise<void>((r) => { begin = r; });
    const drafts = draftAsFound({
      sb, householdId: household.id, people, want, fill, leftOut,
      onEntry: (entry) => {
        times.drafted += 1;
        times.firstMs ||= since();
        phone.line?.enqueue(encoder.encode(`${JSON.stringify(entry)}\n`));
        begin();
      },
    });
    const dinners = new ReadableStream<Uint8Array>({
      start: (c) => { phone.line = c; },
      // The phone hung up: what is being drafted is still billed, and nothing more is started.
      cancel: () => {
        phone.line = null;
        drafts.stop();
      },
    });
    const late = setTimeout(drafts.stop, Math.max(0, FILLING_MS - since()));
    const work = (async () => {
      try {
        const found = await search(people, saved, drafts.add);
        times.found = found.length;
        times.searchMs = since();
      } finally {
        await drafts.finish();
        clearTimeout(late);
        times.totalMs = since();
        console.info('new recipes timing', JSON.stringify(times));
        phone.line?.close();
        phone.line = null;
      }
    })();
    // The first dinner, or the end: a search that failed with nothing to show is said by its status.
    await Promise.race([begun, work]);
    work.catch((e: unknown) => console.error('new recipes failed', e instanceof Error ? e.message : 'unknown'));
    return new Response(dinners, { headers: { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-cache, no-transform' } });
  } catch (e) {
    if (e instanceof SourceLimitError) return NextResponse.json({ error: 'source_limit' }, { status: 429 });
    console.error('new recipes failed', e instanceof Error ? e.message : 'unknown');
    return NextResponse.json({ error: 'search_failed' }, { status: 502 });
  }
}
