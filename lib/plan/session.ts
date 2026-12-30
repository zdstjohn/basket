// Plan my week's draft session as a pure state machine: no React, no I/O, no clock (time comes in as `now`).
// Every answer that can arrive late carries the epoch it was asked in; Start over bumps it, so old answers drop.
// Nothing here writes anything: the draft lives on the phone until "Use this week".
import type { RecipeDraft } from '@/lib/ai/schemas';
import {
  ALL_NEW, budgetPass, placeNew, planWeek, planWeekTraded, spreadOut, total, tryAnother, urlKey, type KidPick, type NewCount, type Night, type PlanBase, type PlanInput,
} from '@/lib/domain/plan';
import type { Meal } from '@/lib/domain/types';
import type { Day } from '@/lib/domain/weeks';
import type { RecipeOption } from '@/lib/recipes/search/provider';
import type { StoredDraft } from './draft-store';
import { newCandidate } from './inputs';

export interface FreshEntry { option: RecipeOption; draft: RecipeDraft }

type Count = NewCount;

export interface Session {
  epoch: number; // bumped by startOver; late answers from an older epoch are dropped
  nights: Night[]; rejected: PlanInput['rejected']; leftOpen: Day[];
  touched: Day[]; // nights the person changed (Try another, Leave this night open)
  fresh: FreshEntry[]; newCount: Count;
  newState: 'off' | 'finding' | 'placed' | 'none'; findingDays: Day[]; findingUntil: number | null;
  /** Nights whose Swap is waiting for another recipe: the old dinner stands beneath until it comes. */
  swapping: Day[];
  priced: boolean; budgetPassDone: boolean; budgetSwapped: Day[];
  restored: boolean; savedByUrl: Record<string, string>;
  /** New recipes the budget pass traded away (meal ids, `new:${urlKey(url)}`): never offered again in this draft. */
  spent: string[];
  /**
   * Why no new recipe is on the draft: a budget step traded it away, or a search came back with nothing. Null when
   * neither (never asked yet, or Start over). Only `searched` says "No new recipe this time" (I2).
   */
  noneWhy: 'traded' | 'searched' | null;
}

export type SessionEvent =
  | { type: 'loaded'; base: PlanBase; stored: StoredDraft | null; newCount: Count; now: number; /** New recipes found for the kids to pick from. */ fresh?: FreshEntry[]; /** Nights answered "Off". */ off?: Day[] }
  | { type: 'reloaded'; base: PlanBase }
  | { type: 'pricesLanded'; base: PlanBase }
  | { type: 'newAsked'; base: PlanBase; epoch: number; now: number }
  | { type: 'newArrived'; base: PlanBase; epoch: number; entries: FreshEntry[]; now: number; /** More are still being read: finding goes on for the nights left. */ more?: boolean }
  | { type: 'newFailed'; epoch: number }
  | { type: 'tick'; now: number }
  | { type: 'tryAnother'; base: PlanBase; day: Day; /** Another recipe can be looked for when none is left, from now. */ now?: number }
  /** What a Swap's own search found; none ends it. */
  | { type: 'swapArrived'; base: PlanBase; epoch: number; day: Day; entries: FreshEntry[] }
  | { type: 'leaveOpen'; base: PlanBase; day: Day }
  | { type: 'setCount'; base: PlanBase; n: Count }
  | { type: 'startOver'; base: PlanBase }
  | { type: 'saved'; url: string; mealId: string };

/** How long "Finding something new…" may show before the saved picks under it stand (P12). */
export const FINDING_MS = 12_000;
/** The same with a night that has no saved pick under it: a whole week of recipes takes longer to read. */
export const FILLING_MS = 45_000;

/** Nights no saved dinner could take, which a new recipe may: not left open by the person, and not touched. */
export const nightsToFill = (s: Pick<Session, 'nights' | 'newCount' | 'touched'>): Day[] =>
  s.newCount === 0 ? [] : s.nights.filter((n) => n.kind === 'open' && n.why !== 'chosen' && !s.touched.includes(n.day)).map((n) => n.day);

/** The scorer's input: the base, with the session's own new recipes, count, passed-over meals and open nights. */
export function inputOf(base: PlanBase, s: Pick<Session, 'fresh' | 'newCount' | 'rejected' | 'leftOpen'>): PlanInput {
  return {
    ...base,
    fresh: s.fresh.map((f) => newCandidate(f.option, f.draft)),
    newCount: s.newCount,
    rejected: s.rejected,
    leftOpen: s.leftOpen,
  };
}

/** "Use this week" waits while new recipes are being found (P12). */
export const canUse = (s: Session): boolean => s.newState !== 'finding';

export function toStored(s: Session, weekStart: string, madeOn: string): StoredDraft {
  return {
    v: 1, weekStart, madeOn, newCount: s.newCount, nights: s.nights, rejected: s.rejected, leftOpen: s.leftOpen,
    touched: s.touched, fresh: s.fresh, savedByUrl: s.savedByUrl, budgetPassDone: s.budgetPassDone, spent: s.spent,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Helpers

const add = <T>(list: T[], x: T): T[] => (list.includes(x) ? list : [...list, x]);

type DraftNight = Extract<Night, { kind: 'draft' }>;
const drafts = (nights: Night[]): DraftNight[] => nights.filter((n): n is DraftNight => n.kind === 'draft');
const newNights = (nights: Night[]): DraftNight[] => drafts(nights).filter((n) => n.isNew);

/** The week's list total with the drafted dinners in it. */
function weekCents(input: PlanInput, nights: Night[]): number {
  const byId = new Map<string, Meal>();
  for (const c of [...input.pool, ...input.fresh]) if (!byId.has(c.meal.id)) byId.set(c.meal.id, c.meal);
  const meals = drafts(nights).flatMap((n) => byId.get(n.mealId) ?? []);
  return input.cost(meals).cents;
}

/** Off at 0; placed while any new recipe is on the draft; none only when none is. */
function settledState(newCount: Count, nights: Night[]): Session['newState'] {
  if (newCount === 0) return 'off';
  return newNights(nights).length > 0 ? 'placed' : 'none';
}

/** Nothing left to find: the state as the draft now stands. While a Swap still waits for its recipe, finding goes on for it. */
const settled = (s: Session): Session =>
  s.swapping.length > 0
    ? { ...s, newState: 'finding', findingDays: s.swapping }
    : { ...s, newState: settledState(s.newCount, s.nights), findingDays: [], findingUntil: null };

/** A search ended with nothing more landing, and why, when nothing new is on the draft. */
const searched = (s: Session): Session => ({ ...settled(s), noneWhy: 'searched' });

const isPick = (picks: KidPick[] | undefined, mealId: string): boolean => (picks ?? []).some((p) => p.mealId === mealId);

/**
 * Nights that asked for a new recipe and kept a dinner of the family's own, once a search for every night has come up
 * short. A night the person has touched is as they want it, and so is a kid's pick.
 */
export const savedInstead = (s: Session, picks?: KidPick[]): Day[] =>
  s.newCount === ALL_NEW && s.newState !== 'finding'
    ? drafts(s.nights).filter((n) => !n.isNew && !isPick(picks, n.mealId) && !s.touched.includes(n.day)).map((n) => n.day)
    : [];

/**
 * "No new recipe this time. These are all from your own list.": only after a search came back with nothing, and only
 * while it is true (no new recipe on the draft). Never after a budget swap traded one away (I2).
 */
export const noNewLine = (s: Session): boolean =>
  s.newCount > 0 && s.newState === 'none' && s.noneWhy === 'searched' && newNights(s.nights).length === 0;

const freshId = (f: FreshEntry): string => `new:${urlKey(f.option.url)}`;

/**
 * The nights that show "Finding something new…": a Swap's, then every night to fill, which count toward the recipes wanted, then saved-pick draft nights that are not busy (from the base; busy ones too when every night is new) and that
 * the person has not touched, one per recipe still wanted. Nights already showing it keep it while they still qualify; the
 * rest are the lowest-total ones, so a touched night's placeholder moves and the others stay put.
 */
function nightsToFind(base: PlanBase, s: Session, showing: Day[] = []): Day[] {
  const fill = [...s.swapping, ...nightsToFill(s)];
  const wanted = s.newCount - newNights(s.nights).length - fill.length;
  if (wanted <= 0) return fill;
  const ok = drafts(s.nights).filter((n) => !n.isNew && !isPick(base.picks, n.mealId) && (s.newCount === ALL_NEW || !base.busy.includes(n.day)) && !s.touched.includes(n.day));
  const kept = showing.filter((d) => ok.some((n) => n.day === d));
  const more = ok
    .filter((n) => !kept.includes(n.day))
    .map((n, i) => ({ day: n.day, total: total(n.points), i }))
    .sort((a, b) => a.total - b.total || a.i - b.i)
    .map((x) => x.day);
  return [...fill, ...[...kept, ...more].slice(0, wanted)];
}

/** A search that fills the week night by night: some have nothing under them, or every night gets a new recipe. */
export const fills = (s: Pick<Session, 'nights' | 'newCount' | 'touched'>): boolean => s.newCount === ALL_NEW || nightsToFill(s).length > 0;

/** The new recipes held, with these added: one per recipe page, matched the way its meal id is; a spent one never comes back. */
function withEntries(s: Session, entries: FreshEntry[]): FreshEntry[] {
  const known = new Set([...s.fresh.map(freshId), ...s.spent]);
  const fresh = [...s.fresh];
  for (const f of entries) {
    const id = freshId(f);
    if (known.has(id)) continue;
    known.add(id);
    fresh.push(f);
  }
  return fresh;
}

const sameDays = (a: Day[], b: Day[]): boolean => a.length === b.length && a.every((d, i) => d === b[i]);

/**
 * While finding, the placeholders follow the draft; with none left, finding ends and a late answer drops. Nothing
 * changed gives the same session object (R3), so the hook can tell no request is needed.
 */
function refind(base: PlanBase, from: Session): Session {
  if (from.newState !== 'finding') return from;
  // A Swap's night that was planned elsewhere, or left open, waits for nothing.
  const swapping = from.swapping.filter((d) => from.nights.some((n) => n.day === d && n.kind === 'draft'));
  const s = sameDays(swapping, from.swapping) ? from : { ...from, swapping };
  const findingDays = nightsToFind(base, s, s.findingDays);
  if (findingDays.length > 0) return sameDays(findingDays, s.findingDays) ? s : { ...s, findingDays };
  return settled(s);
}

/** New recipes a budget step traded away leave `fresh` and are spent: nothing brings them back in this draft. */
function spend(s: Session, gone: string[]): Session {
  if (gone.length === 0) return s;
  return { ...s, noneWhy: 'traded', fresh: s.fresh.filter((f) => !gone.includes(freshId(f))), spent: [...s.spent, ...gone.filter((id) => !s.spent.includes(id))] };
}

/** `planWeek` for the session: a new recipe its own budget step trades away is spent, as the P4 pass does (R1). */
function replan(base: PlanBase, s: Session, keep: Night[] = []): Session {
  const { nights, traded } = planWeekTraded(inputOf(base, s), keep);
  return spend({ ...s, nights }, traded);
}

/** Turns the surplus new-recipe nights (latest days first) back into saved picks. */
function dropSurplusNew(base: PlanBase, s: Session, n: Count): Night[] {
  const news = newNights(s.nights);
  const surplus = news.length - n;
  if (surplus <= 0) return s.nights;
  const order = (d: Day): number => base.days.indexOf(d);
  const dropped = news.filter((x) => !isPick(base.picks, x.mealId)).sort((a, b) => order(b.day) - order(a.day)).slice(0, surplus);
  const droppedDays = new Set(dropped.map((x) => x.day));
  const droppedIds = new Set(dropped.map((x) => x.mealId));
  const input = inputOf(base, { ...s, newCount: n });
  const keep = s.nights.filter((x) => !droppedDays.has(x.day));
  const nights = planWeek({ ...input, fresh: input.fresh.filter((c) => !droppedIds.has(c.meal.id)) }, keep);
  // A night with no saved dinner to go back to takes its new recipe again.
  return placeNew(input, nights, nights.filter((x) => x.kind === 'draft').map((x) => x.day));
}

// ---------------------------------------------------------------------------------------------------------------
// The machine

function loaded(e: Extract<SessionEvent, { type: 'loaded' }>): Session {
  const st = e.stored;
  const s: Session = {
    epoch: 0,
    nights: [],
    rejected: st?.rejected ?? {},
    leftOpen: st?.leftOpen ?? e.off ?? [],
    touched: st?.touched ?? [],
    fresh: st?.fresh ?? e.fresh ?? [],
    newCount: e.newCount,
    newState: 'none',
    findingDays: [],
    findingUntil: null,
    swapping: [],
    priced: false,
    budgetPassDone: st?.budgetPassDone ?? false,
    budgetSwapped: [],
    restored: st !== null,
    savedByUrl: st?.savedByUrl ?? {},
    spent: st?.spent ?? [],
    noneWhy: null,
  };
  const planned = replan(e.base, s, st?.nights ?? []);
  // A stored draft made with more new recipes than the phone now asks for gives the surplus back.
  // New recipes past the count are not surplus on their own: they fill nights no saved dinner could take.
  const nights = st && st.newCount > e.newCount ? dropSurplusNew(e.base, planned, e.newCount) : planned.nights;
  return { ...planned, nights, newState: settledState(e.newCount, nights) };
}

/**
 * One event in, the next session out. While there is no session, every event but `loaded` is ignored (null). An
 * event that changes nothing returns the same session object.
 */
export function step(s: Session | null, e: SessionEvent): Session | null {
  if (s === null) return e.type === 'loaded' ? loaded(e) : null;

  switch (e.type) {
    case 'loaded':
      // The draft on screen stands: later reads come as `reloaded`, and a late first answer never replaces it.
      return s;

    case 'reloaded': {
      // Kept nights stay, nights no longer open drop out, a meal that left the running is re-picked.
      return refind(e.base, replan(e.base, s, s.nights));
    }

    case 'pricesLanded': {
      // P4: re-score with every night kept, then at most one automatic budget pass, on untouched nights only.
      const next: Session = { ...replan(e.base, s, s.nights), priced: true };
      const { nights } = next;
      const input = inputOf(e.base, next);
      const { targetCents, cushionCents } = e.base.budget;
      // With every night still getting its new recipe, the saved picks beneath are not worth trading.
      if (s.newCount === ALL_NEW && s.newState === 'finding') return next;
      if (s.budgetPassDone || weekCents(input, nights) <= targetCents + cushionCents) return next;
      const pass = budgetPass(input, nights, s.touched);
      const passed: Session = { ...next, nights: pass.nights, budgetSwapped: pass.swapped, budgetPassDone: true };
      // A new recipe the pass traded away is spent for this draft: nothing brings it back, so P4 stays one pass.
      const left = new Set(drafts(pass.nights).map((n) => n.mealId));
      const gone = newNights(nights).map((n) => n.mealId).filter((id) => !left.has(id));
      if (gone.length === 0) return passed;
      const spent = spend(passed, gone);
      return s.newState === 'finding' ? refind(e.base, spent) : { ...spent, newState: settledState(s.newCount, pass.nights) };
    }

    case 'newAsked': {
      if (e.epoch !== s.epoch) return s;
      // Already finding: the first limit stands (M1).
      if (s.newState === 'finding') return refind(e.base, s);
      // Nothing to find when the count is met, or no untouched non-busy night is left to show it on.
      const findingDays = nightsToFind(e.base, s);
      if (findingDays.length === 0) return s;
      return { ...s, newState: 'finding', findingUntil: e.now + (fills(s) ? FILLING_MS : FINDING_MS), findingDays, noneWhy: null };
    }

    case 'newArrived': {
      // The one to spare, once every night has its new recipe: kept for a Swap, and no night changes.
      if (e.more && e.epoch === s.epoch && s.newState === 'placed' && s.newCount === ALL_NEW && nightsToFind(e.base, s).length === 0) {
        const fresh = withEntries(s, e.entries);
        return fresh.length === s.fresh.length ? s : { ...s, fresh };
      }
      if (e.epoch !== s.epoch || s.newState !== 'finding') return s;
      const ended = searched(s);
      const fresh = withEntries(s, e.entries);
      // A new recipe lands only on a night still showing the placeholder (never one the person touched).
      const frozen = s.nights.map((n) => n.day).filter((d) => !s.findingDays.includes(d) || s.swapping.includes(d));
      const before = newNights(s.nights).length;
      const input = inputOf(e.base, { ...s, fresh });
      const placed = placeNew(input, s.nights, frozen);
      // They come in any order, so the ones already landed make room for each other. Nights the person changed stay.
      const nights = s.newCount === ALL_NEW ? spreadOut(input, placed, [...s.touched, ...s.swapping]) : placed;
      // Nowhere to land: dropped quietly, and no night changes.
      if (e.more) return refind(e.base, { ...s, fresh, nights });
      if (newNights(nights).length <= before) return ended;
      return { ...ended, fresh, nights, newState: s.swapping.length > 0 ? 'finding' : 'placed', noneWhy: null };
    }

    case 'newFailed':
      if (e.epoch !== s.epoch || s.newState !== 'finding') return s;
      return searched(s);

    case 'tick':
      if (s.newState !== 'finding' || s.findingUntil === null || e.now < s.findingUntil) return s;
      // The saved picks under the placeholders stand, and so does the dinner a Swap was waiting to replace.
      return searched({
        ...s, swapping: [],
        nights: s.nights.map((n) => (n.kind === 'draft' && s.swapping.includes(n.day) ? { ...n, exhausted: true as const } : n)),
      });

    case 'tryAnother': {
      const night = s.nights.find((n) => n.day === e.day);
      if (!night || night.kind !== 'draft') return s;
      const rejected = { ...s.rejected, [e.day]: add(s.rejected[e.day] ?? [], night.mealId) };
      const next: Session = { ...s, rejected, touched: add(s.touched, e.day) };
      const nights = tryAnother(inputOf(e.base, next), s.nights, e.day);
      const after = nights.find((n) => n.day === e.day);
      // Every night new, and none left to swap to: another is looked for, with this one standing until it comes.
      if (e.now !== undefined && s.newCount === ALL_NEW && night.isNew && after?.kind === 'draft' && after.exhausted) {
        return {
          ...next, newState: 'finding', swapping: add(s.swapping, e.day), findingDays: add(s.findingDays, e.day),
          findingUntil: Math.max(s.findingUntil ?? 0, e.now + FILLING_MS),
        };
      }
      return refind(e.base, { ...next, nights });
    }

    case 'swapArrived': {
      if (e.epoch !== s.epoch || !s.swapping.includes(e.day)) return s;
      const next: Session = {
        ...s, fresh: withEntries(s, e.entries), swapping: s.swapping.filter((d) => d !== e.day),
        findingDays: s.findingDays.filter((d) => d !== e.day),
      };
      const done: Session = { ...next, nights: tryAnother(inputOf(e.base, next), s.nights, e.day) };
      return done.findingDays.length > 0 ? done : settled(done);
    }

    case 'leaveOpen': {
      if (!s.nights.some((n) => n.day === e.day)) return s;
      const next: Session = { ...s, leftOpen: add(s.leftOpen, e.day), touched: add(s.touched, e.day) };
      return refind(e.base, replan(e.base, next, s.nights));
    }

    case 'setCount': {
      if (e.n === s.newCount) return s;
      if (e.n === 0) {
        const nights = dropSurplusNew(e.base, s, 0);
        return { ...s, newCount: 0, nights, newState: 'off', findingDays: [], findingUntil: null, swapping: [] };
      }
      if (e.n < s.newCount) {
        const nights = dropSurplusNew(e.base, s, e.n);
        const next: Session = { ...s, newCount: e.n, nights };
        if (s.newState === 'finding') return refind(e.base, next);
        return { ...next, newState: settledState(e.n, nights) };
      }
      // Raising: new recipes already found go back first, never on a night the person touched; the hook asks for
      // more if they do not fill it.
      const raised: Session = { ...s, newCount: e.n };
      const nights = placeNew(inputOf(e.base, raised), s.nights, s.touched);
      const next: Session = { ...raised, nights };
      if (s.newState === 'finding') return refind(e.base, next);
      return { ...next, newState: settledState(e.n, nights) };
    }

    case 'startOver': {
      const cleared: Session = {
        ...s, epoch: s.epoch + 1, rejected: {}, leftOpen: [], touched: [], budgetSwapped: [], restored: false,
        findingDays: [], findingUntil: null, swapping: [], noneWhy: null,
      };
      const planned = replan(e.base, cleared);
      return { ...planned, newState: settledState(s.newCount, planned.nights) };
    }

    case 'saved':
      return { ...s, savedByUrl: { ...s.savedByUrl, [e.url]: e.mealId } };
  }
}
