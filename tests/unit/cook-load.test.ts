// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MealRow } from '@/lib/db/rows';
import { FETCH_CAP_MS, fetchCookSnapshot, FILL_WAIT_MS, loadCook, readCookParams, SLOW_MS } from '@/lib/cook/load';
import { loadCook as readKept, saveCook, type CookSnapshot } from '@/lib/cook/store';
import { stub, type Op } from '../helpers/sb-stub';

const M = '3f2a1c9e-1111-4222-8333-444455556666';
const N = '9a8b7c6d-1111-4222-8333-444455556666';
const H = 'house-1';

const row = (over: Partial<MealRow> = {}): MealRow =>
  ({
    id: M,
    household_id: H,
    name: 'Chicken tacos',
    base_servings: 4,
    ingredients: [{ canonical: 'boneless chicken thighs', amount: 1, unit: 'lb', role: 'meat' }],
    veg_swap: null,
    everyone_vegetarian: false,
    is_favorite: true,
    person_changes: [],
    steps: ['Cook the chicken.', 'Fill the tortillas.'],
    total_minutes: 30,
    method: null,
    make_ahead: false,
    rating: null,
    rating_count: null,
    likes: null,
    source_url: 'https://www.allrecipes.com/recipe/1',
    facts_checked_at: '2026-11-01T00:00:00Z',
    ...over,
  }) as unknown as MealRow;

const person = { id: 'p1', name: 'Mom', age: 38, diet: 'vegetarian', appetite: 1, dislikes: [], allergies: [], updated_at: null, sort: 0 };

function sbFor(o: { meal?: MealRow | null; night?: { meal_id: string; servings_override: number | null } | null; peopleError?: boolean } = {}) {
  return stub((op: Op) => {
    if (op.table === 'meals') return { data: o.meal === null ? [] : [o.meal ?? row()] };
    if (op.table === 'people') return o.peopleError ? { error: { message: 'people down' } } : { data: [person] };
    if (op.table === 'week_meals') return { data: o.night ?? null };
    return undefined;
  });
}

describe('readCookParams', () => {
  it('reads the meal and the night', () => {
    expect(readCookParams(`?meal=${M}&night=${N}`)).toEqual({ mealId: M, nightId: N });
    expect(readCookParams(`?meal=${M}`)).toEqual({ mealId: M, nightId: null });
    expect(readCookParams(`?meal=${M}&night=x`)).toEqual({ mealId: M, nightId: null });
  });
  it('refuses anything without a meal uuid', () => {
    expect(readCookParams('?meal=nope')).toBeNull();
    expect(readCookParams('')).toBeNull();
    expect(readCookParams(`?night=${N}`)).toBeNull();
  });
});

describe('fetchCookSnapshot', () => {
  it('takes the night’s servings when that night is this meal’s', async () => {
    const { sb } = sbFor({ night: { meal_id: M, servings_override: 7.6 } });
    expect((await fetchCookSnapshot(sb, H, M, N))?.servingsOverride).toBe(7.6);
  });
  it('ignores a night that holds another meal', async () => {
    const { sb } = sbFor({ night: { meal_id: 'other', servings_override: 7.6 } });
    expect((await fetchCookSnapshot(sb, H, M, N))?.servingsOverride).toBeNull();
  });
  it('reads no night when none is given', async () => {
    const { sb, ops } = sbFor();
    await fetchCookSnapshot(sb, H, M, null);
    expect(ops.some((o) => o.table === 'week_meals')).toBe(false);
  });
  it('is null when the household has no such meal', async () => {
    const { sb } = sbFor({ meal: null });
    expect(await fetchCookSnapshot(sb, H, M, null)).toBeNull();
    const other = sbFor({ meal: row({ household_id: 'elsewhere' }) });
    expect(await fetchCookSnapshot(other.sb, H, M, null)).toBeNull();
  });
  it('rejects when the people cannot be read', async () => {
    const { sb } = sbFor({ peopleError: true });
    await expect(fetchCookSnapshot(sb, H, M, null)).rejects.toThrow('people down');
  });
  it('asks for steps when a link was never read, and names the site', async () => {
    const { sb } = sbFor({ meal: row({ steps: null, facts_checked_at: null }) });
    const snap = await fetchCookSnapshot(sb, H, M, null);
    expect(snap?.needsFacts).toBe(true);
    expect(snap?.steps).toBeNull();
    expect(snap?.sourceName).toBe('Allrecipes');
  });
  it('builds a snapshot the phone keeps: every nullable field is written, so it reads back', async () => {
    localStorage.clear();
    const { sb } = sbFor({ meal: row({ steps: null, total_minutes: null, source_url: null, facts_checked_at: '2026-11-01T00:00:00Z' }) });
    const snap = (await fetchCookSnapshot(sb, H, M, null))!;
    for (const k of ['steps', 'totalMinutes', 'sourceUrl', 'sourceName', 'servingsOverride'] as const) expect(snap[k]).toBeNull();
    expect(saveCook(snap)).toBe(true);
    expect(readKept(M)).toEqual(JSON.parse(JSON.stringify(snap)));
    const full = (await fetchCookSnapshot(sbFor().sb, H, M, null))!;
    expect(saveCook(full)).toBe(true);
    expect(readKept(M)?.steps).toEqual(['Cook the chicken.', 'Fill the tortillas.']);
  });
});

const snap = (over: Partial<CookSnapshot> = {}): CookSnapshot => ({
  v: 1, mealId: 'm', meal: { id: 'm', name: 'Tacos', baseServings: 4, ingredients: [], vegSwap: null, everyoneVegetarian: false, isFavorite: false },
  steps: ['One.'], totalMinutes: null, sourceUrl: null, sourceName: null, people: [], servingsOverride: null, needsFacts: false, ...over,
});

function deps(over: Partial<Parameters<typeof loadCook>[0]> = {}) {
  const d = {
    mealId: 'm',
    fetch: vi.fn(async (): Promise<CookSnapshot | null> => snap()),
    cached: vi.fn((): CookSnapshot | null => null),
    placeToday: false,
    save: vi.fn(() => true),
    fill: vi.fn(async () => 1),
    // A wait never ends unless a test says so: the network answers first.
    wait: vi.fn((ms: number): Promise<void> => new Promise(() => void ms)),
    online: vi.fn(() => true),
    onGettingSteps: vi.fn(),
    onFresh: vi.fn(),
    ...over,
  };
  return d;
}

beforeEach(() => vi.restoreAllMocks());

describe('loadCook', () => {
  it('opens a fetched recipe and keeps it', async () => {
    const d = deps({ save: vi.fn(() => false) });
    const s = await loadCook(d);
    expect(s).toEqual({ kind: 'ready', snap: snap(), fromPhone: false, kept: false });
    expect(d.fill).not.toHaveBeenCalled();
  });

  it('gets the steps first when they may be found', async () => {
    const first = snap({ steps: null, needsFacts: true });
    const second = snap({ steps: ['Found.'], needsFacts: false });
    const d = deps({ fetch: vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(second) });
    const s = await loadCook(d);
    expect(d.onGettingSteps).toHaveBeenCalledOnce();
    expect(d.fill).toHaveBeenCalledWith('m');
    expect(d.fetch).toHaveBeenCalledTimes(2);
    expect(s).toMatchObject({ kind: 'ready', snap: second });
    expect(d.save).toHaveBeenCalledWith(second);
  });

  it('does not wait on a fill that never settles', async () => {
    const first = snap({ steps: null, needsFacts: true });
    const d = deps({
      fetch: vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(snap()),
      fill: vi.fn(() => new Promise(() => {})),
      wait: vi.fn((ms: number) => (ms === FILL_WAIT_MS ? Promise.resolve() : new Promise<void>(() => {}))),
    });
    const s = await loadCook(d);
    expect(d.wait).toHaveBeenCalledWith(FILL_WAIT_MS);
    expect(FILL_WAIT_MS).toBe(6000);
    expect(d.fetch).toHaveBeenCalledTimes(2);
    expect(s.kind).toBe('ready');
  });

  it('keeps the first snapshot when the second read fails', async () => {
    const first = snap({ steps: null, needsFacts: true });
    const d = deps({ fetch: vi.fn().mockResolvedValueOnce(first).mockRejectedValueOnce(new Error('x')) });
    expect(await loadCook(d)).toMatchObject({ kind: 'ready', snap: first, fromPhone: false });
  });

  it('is an error when there is no such recipe, and keeps nothing', async () => {
    const d = deps({ fetch: vi.fn(async () => null) });
    expect(await loadCook(d)).toEqual({ kind: 'error' });
    expect(d.save).not.toHaveBeenCalled();
  });

  it('falls back to the phone, or says why it cannot', async () => {
    const boom = vi.fn(async () => {
      throw new Error('net');
    });
    const kept = snap();
    expect(await loadCook(deps({ fetch: boom, cached: () => kept }))).toEqual({ kind: 'ready', snap: kept, fromPhone: true, kept: true });
    expect(await loadCook(deps({ fetch: boom, online: () => false }))).toEqual({ kind: 'offline_missing' });
    expect(await loadCook(deps({ fetch: boom, online: () => true }))).toEqual({ kind: 'error' });
  });

  it('mid-cook: opens from the phone at once, then refreshes in the background', async () => {
    const kept = snap();
    const fresh = snap({ steps: ['New.'] });
    let resolve!: (s: CookSnapshot) => void;
    const d = deps({ cached: () => kept, placeToday: true, fetch: vi.fn(() => new Promise<CookSnapshot | null>((r) => (resolve = r))) });
    expect(await loadCook(d)).toEqual({ kind: 'ready', snap: kept, fromPhone: true, kept: true });
    expect(d.save).not.toHaveBeenCalled();
    resolve(fresh);
    await vi.waitFor(() => expect(d.onFresh).toHaveBeenCalledWith(fresh, true));
    expect(d.save).toHaveBeenCalledWith(fresh);
  });

  describe('no signal or a weak one', () => {
    const never = () => new Promise<CookSnapshot | null>(() => {});
    const waitFor = (fires: number) => vi.fn((ms: number) => (ms === fires ? Promise.resolve() : new Promise<void>(() => {})));

    it('offline with the recipe on the phone: opens the phone’s copy without asking the network', async () => {
      const kept = snap();
      const d = deps({ cached: () => kept, online: () => false, fetch: vi.fn(never) });
      expect(await loadCook(d)).toEqual({ kind: 'ready', snap: kept, fromPhone: true, kept: true });
      expect(d.fetch).not.toHaveBeenCalled();
      expect(d.wait).not.toHaveBeenCalled();
    });

    it('offline with no copy: says it is not on this phone at once', async () => {
      const d = deps({ online: () => false, fetch: vi.fn(never) });
      expect(await loadCook(d)).toEqual({ kind: 'offline_missing' });
      expect(d.fetch).not.toHaveBeenCalled();
    });

    it('slow network with a copy: opens it after 4 s, then saves and refreshes when the read lands', async () => {
      const kept = snap();
      const fresh = snap({ steps: ['New.'] });
      let resolve!: (s: CookSnapshot) => void;
      const d = deps({ cached: () => kept, wait: waitFor(SLOW_MS), fetch: vi.fn(() => new Promise<CookSnapshot | null>((r) => (resolve = r))) });
      expect(SLOW_MS).toBe(4000);
      expect(await loadCook(d)).toEqual({ kind: 'ready', snap: kept, fromPhone: true, kept: true });
      expect(d.wait).toHaveBeenCalledWith(SLOW_MS);
      expect(d.save).not.toHaveBeenCalled();
      resolve(fresh);
      await vi.waitFor(() => expect(d.onFresh).toHaveBeenCalledWith(fresh, true));
      expect(d.save).toHaveBeenCalledWith(fresh);
    });

    it('slow network with a copy: a read that fails late changes nothing', async () => {
      let reject!: (e: Error) => void;
      const d = deps({ cached: () => snap(), wait: waitFor(SLOW_MS), fetch: vi.fn(() => new Promise<CookSnapshot | null>((_, r) => (reject = r))) });
      expect((await loadCook(d)).kind).toBe('ready');
      reject(new Error('late'));
      await new Promise((r) => setTimeout(r, 0));
      expect(d.onFresh).not.toHaveBeenCalled();
    });

    it('a copy and a network that answers inside 4 s: the network’s copy opens', async () => {
      const fresh = snap({ steps: ['New.'] });
      const d = deps({ cached: () => snap(), fetch: vi.fn(async () => fresh) });
      expect(await loadCook(d)).toEqual({ kind: 'ready', snap: fresh, fromPhone: false, kept: true });
    });

    it('no copy, online, a read that never answers: shows the error by the timeout', async () => {
      const d = deps({ wait: waitFor(FETCH_CAP_MS), fetch: vi.fn(never) });
      expect(FETCH_CAP_MS).toBe(12000);
      expect(await loadCook(d)).toEqual({ kind: 'error' });
      expect(d.wait).toHaveBeenCalledWith(FETCH_CAP_MS);
      expect(d.wait).not.toHaveBeenCalledWith(SLOW_MS);
    });
  });

  it('mid-cook: a failed refresh is ignored', async () => {
    const d = deps({ cached: () => snap(), placeToday: true, fetch: vi.fn(async () => { throw new Error('x'); }) });
    expect((await loadCook(d)).kind).toBe('ready');
    await Promise.resolve();
    expect(d.onFresh).not.toHaveBeenCalled();
  });
});
