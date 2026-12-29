// The Plan my week hook's decisions, as pure functions: what the screen shows, whether to ask for new recipes now,
// and which leads are worth a draft. No React, no I/O, no clock (time comes in as `now`).
import { latestAnswer, summarize, type Verdict } from '@/lib/domain/verdicts';
import { CUISINES, cuisineOf, type Cuisine } from '@/lib/domain/variety';
import { ALL_NEW, urlKey, type PlanBase } from '@/lib/domain/plan';
import type { Taste } from '@/lib/domain/tastes';
import type { Day } from '@/lib/domain/weeks';
import type { MealRow } from '@/lib/db/rows';
import type { MatchRow } from '@/lib/list/matches';
import type { ListInputs } from '@/lib/useWeekList';
import type { RecipeOption } from '@/lib/recipes/search/provider';
import { nightsToFill, step, type Session, type SessionEvent } from './session';

/** New recipes are asked for at most once a minute. */
export const ASK_GAP_MS = 60_000;

export const matchKey = (m: Pick<MatchRow, 'locationId' | 'canonical'>): string => `${m.locationId}|${m.canonical}`;

/** The list's inputs with the searches fetched here folded in: the newer `fetchedAt` wins. */
export function withMatches(raw: ListInputs, fetched: ReadonlyMap<string, MatchRow>): ListInputs {
  if (fetched.size === 0) return raw;
  const byKey = new Map((raw.matches ?? []).map((m) => [matchKey(m), m]));
  for (const [k, f] of fetched) {
    const old = byKey.get(k);
    if (!old || f.fetchedAt > old.fetchedAt) byKey.set(k, f);
  }
  return { ...raw, matches: [...byKey.values()] };
}

/** Something of the family's own to plan from: a favorite, or a meal most of the family liked last time. */
export function plannable(rows: Pick<MealRow, 'id' | 'is_favorite'>[], verdicts: Verdict[]): boolean {
  return rows.some((r) => {
    if (r.is_favorite) return true;
    const a = latestAnswer(verdicts, r.id);
    if (!a) return false;
    const { liked, tried } = summarize(a);
    return liked > 0 && liked * 2 >= tried;
  });
}

/** The pool's three most common kinds of cooking, most first (ties in the usual order). */
export function topCuisines(pool: PlanBase['pool']): Cuisine[] {
  const counts = new Map<Cuisine, number>();
  for (const c of pool) {
    const k = cuisineOf(c.meal);
    if (k) counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return [...counts]
    .sort((a, b) => b[1] - a[1] || CUISINES.indexOf(a[0]) - CUISINES.indexOf(b[0]))
    .slice(0, 3)
    .map(([k]) => k);
}

/** A failed draft call that means "stop asking now"; any other failure moves on to the next recipe. */
export const stopsDrafting = (kind: string): boolean =>
  kind === 'cap' || kind === 'slow' || kind === 'busy' || kind === 'source_limit' || kind === 'unauthorized';

export type AskDecision =
  /** `settled`: the person's raise, if any, is answered (nothing is wanted, or it cannot be asked): forget it. */
  | { kind: 'skip'; settled: boolean }
  | { kind: 'wait'; ms: number }
  | { kind: 'ask'; event: Extract<SessionEvent, { type: 'newAsked' }>; want: number; /** How many of them are for quick nights. */ quick: number };

/**
 * Whether to ask for new recipes now. The hook asks on its own once (`autoAsk`: on load and after Start over) and
 * when the person raised the count (`personAsked`); never on its own while a recipe is spent. A raise that wants
 * nothing is settled at once, so it can never turn into an ask of the hook's own later (I1).
 */
export function decideAsk(o: {
  session: Session | null; base: PlanBase | null; offline: boolean; asking: boolean;
  personAsked: boolean; autoAsk: boolean; lastAsk: number; now: number;
}): AskDecision {
  const s = o.session;
  if (!s || !o.base) return { kind: 'skip', settled: false };
  if (s.newCount === 0 || o.offline) return { kind: 'skip', settled: true };
  // A raise that wants nothing is settled first, even with a request out, so it can never become an ask later.
  if (s.newCount !== ALL_NEW && s.newCount <= s.fresh.length && nightsToFill(s).length === 0) return { kind: 'skip', settled: true };
  // A request is out: a raise made meanwhile waits for it to end.
  if (o.asking) return { kind: 'skip', settled: false };
  if (!o.personAsked && (!o.autoAsk || s.spent.length > 0)) return { kind: 'skip', settled: false };
  const event = { type: 'newAsked' as const, base: o.base, epoch: s.epoch, now: o.now };
  const next = step(s, event);
  // Nothing to find (the count is met, or no night is left to show "Finding…" on), or already finding.
  if (next === s || next === null) return { kind: 'skip', settled: true };
  const wait = o.lastAsk + ASK_GAP_MS - o.now;
  if (wait > 0) return { kind: 'wait', ms: wait };
  const { busy } = o.base;
  return { kind: 'ask', event, want: next.findingDays.length, quick: next.findingDays.filter((d) => busy.includes(d)).length };
}

/**
 * The Swap waiting for a recipe, and the picked cuisines to look in: one that neither neighboring night has, the
 * night's own first, then another each time the person swaps again. Null when none waits.
 */
export function swapAsk(s: Session, tastes: Taste[], days: Day[]): { day: Day; tastes: Taste[] } | null {
  const day = s.swapping[0];
  if (day === undefined) return null;
  if (tastes.length === 0) return { day, tastes: [] };
  const on = (d: Day | undefined): Taste | undefined => {
    const n = s.nights.find((x) => x.day === d);
    return n?.kind === 'draft' ? s.fresh.find((f) => `new:${urlKey(f.option.url)}` === n.mealId)?.option.taste : undefined;
  };
  const at = days.indexOf(day);
  const beside = [on(days[at - 1]), on(days[at + 1])];
  const apart = tastes.filter((t) => !beside.includes(t));
  const from = apart.length > 0 ? apart : tastes;
  const own = on(day);
  const start = own ? Math.max(0, from.indexOf(own)) : 0;
  const before = Math.max(0, (s.rejected[day]?.length ?? 1) - 1);
  return { day, tastes: [from[(start + before) % from.length]] };
}

/** The leads worth a draft: never one already found or spent in this draft (its answer would be dropped). */
export function freshLeads(options: RecipeOption[], s: Pick<Session, 'fresh' | 'spent'>): RecipeOption[] {
  const held = new Set([...s.fresh.map((f) => `new:${urlKey(f.option.url)}`), ...s.spent]);
  return options.filter((o) => !held.has(`new:${urlKey(o.url)}`));
}

/** The found and spent recipes as link keys, for the route to skip: at most 50, spent ones first. */
export function excludeKeys(s: Pick<Session, 'fresh' | 'spent'>): string[] {
  const keys = [...s.spent.map((id) => id.replace(/^new:/, '')), ...s.fresh.map((f) => urlKey(f.option.url))];
  return [...new Set(keys)].slice(0, 50);
}

/** A request's answer can still land: the session is finding, in the epoch it was asked in. */
export const stillWanted = (s: Session | null, epoch: number): boolean => !!s && s.epoch === epoch && s.newState === 'finding';

export type ScreenState = 'loading' | 'ready' | 'error' | 'offline';

/**
 * What the screen shows. The error and offline states show only with no draft on screen (I2): with no week data,
 * or when the pool or the list inputs failed to load, or after 10 s with nothing to draft from.
 */
export function screenState(o: {
  hasSession: boolean; hasData: boolean; weekError: boolean; offline: boolean;
  /** The pool read or the list inputs failed, with nothing held. */
  inputsFailed: boolean;
  /** 10 s passed without the week, the pool and the list inputs. */
  timedOut: boolean;
}): ScreenState {
  if (o.hasSession) return 'ready';
  const failed = !o.hasData ? o.weekError || o.offline : o.inputsFailed || o.timedOut;
  if (failed || o.timedOut) return o.offline ? 'offline' : 'error';
  return 'loading';
}
