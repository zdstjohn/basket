import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RecipeDraft } from '@/lib/ai/schemas';
import type { MealRow } from '@/lib/db/rows';
import type { Night } from '@/lib/domain/plan';
import type { IngredientLine, Person, PersonChange } from '@/lib/domain/types';
import type { Day } from '@/lib/domain/weeks';
import { stub, type Op } from '../helpers/sb-stub';

const listPeople = vi.fn<(...a: unknown[]) => Promise<Person[]>>();
const getMeals = vi.fn<(sb: unknown, ids: string[]) => Promise<MealRow[]>>();
const listMealsBySource = vi.fn<(...a: unknown[]) => Promise<{ id: string; source_url: string; times_planned: number }[]>>();
const saveMeal = vi.fn<(sb: unknown, householdId: string, draft: Record<string, unknown>) => Promise<MealRow>>();

vi.mock('@/lib/db/queries/household', async (orig) => ({
  ...(await orig<typeof import('@/lib/db/queries/household')>()),
  listPeople: (...a: unknown[]) => listPeople(...a),
}));
vi.mock('@/lib/db/queries/meals', async (orig) => ({
  ...(await orig<typeof import('@/lib/db/queries/meals')>()),
  getMeals: (sb: unknown, ids: string[]) => getMeals(sb, ids),
  listMealsBySource: (...a: unknown[]) => listMealsBySource(...a),
  saveMeal: (sb: unknown, h: string, d: Record<string, unknown>) => saveMeal(sb, h, d),
}));

const { addDraftToWeek, SaveFailedError } = await import('@/lib/plan/use');

// ---------------------------------------------------------------------------------------------------------------
// Fixtures. The week starts on Sunday 29 Nov; today is Tuesday 1 Dec, so Sunday and Monday are past.

const WEEK_START = '2026-11-29';
const TODAY = '2026-12-01';

const line = (canonical: string, role: IngredientLine['role'] = 'produce'): IngredientLine => ({ canonical, amount: 1, unit: 'each', role });

const person = (id: string, allergies: string[] = []): Person => ({
  id, name: id, age: 30, diet: 'none', appetite: 1, dislikes: [], allergies,
});

function row(id: string, ingredients: IngredientLine[], o: { source_url?: string | null; person_changes?: PersonChange[] } = {}): MealRow {
  return {
    id,
    name: `Meal ${id}`,
    base_servings: 4,
    ingredients,
    veg_swap: null,
    everyone_vegetarian: false,
    is_favorite: true,
    person_changes: o.person_changes ?? [],
    source_url: o.source_url ?? null,
    times_planned: 1,
  } as unknown as MealRow;
}

function recipe(name: string, url: string, ingredients: IngredientLine[] = [line('rice')]): RecipeDraft {
  return {
    name, baseServings: 4, ingredients, vegSwap: null, sourceUrl: url,
    photo: { url: 'https://img.example.com/a.jpg', credit: 'Example', creditUrl: 'https://example.com' },
    personChanges: [], steps: ['Cook it.'], totalMinutes: 30, method: 'stovetop', makeAhead: false,
    rating: 4.5, ratingCount: 120, likes: null,
  };
}

const draft = (day: Day, mealId: string, isNew = false): Night => ({ day, kind: 'draft', mealId, isNew, points: [], addsCents: null });

const isUpsert = (o: Op) => o.table === 'week_meals' && o.verb === 'upsert';

/** A stand-in client whose week insert takes every row it is given (or fails, when asked). */
function client(fail = false) {
  return stub((op) => {
    if (!isUpsert(op)) return undefined;
    if (fail) return { error: { message: 'network' } };
    const rows = op.payload as { day: string; meal_id: string }[];
    return { data: rows.map((r, i) => ({ id: `n${i}`, day: r.day, meal_id: r.meal_id })) };
  });
}

const upserted = (ops: Op[]) => ops.filter(isUpsert).map((o) => (o.payload as { day: string; meal_id: string }[]).map((r) => [r.day, r.meal_id]));

function opts(nights: Night[], fresh: [string, RecipeDraft][] = [], savedByUrl: Record<string, string> = {}) {
  return {
    householdId: 'h1', weekId: 'w1', weekStart: WEEK_START, today: TODAY, slot: 'dinner',
    nights, fresh: new Map(fresh), savedByUrl,
  };
}

const PASTA = row('m1', [line('pasta'), line('tomatoes')]);
const PESTO = row('m2', [line('basil'), line('walnuts')]);
const SOUP = row('m3', [line('carrots'), line('onions')]);
const ROWS = new Map([PASTA, PESTO, SOUP].map((r) => [r.id, r]));

beforeEach(() => {
  vi.resetAllMocks();
  listPeople.mockResolvedValue([person('p1'), person('p2')]);
  getMeals.mockImplementation(async (_sb, ids) => ids.flatMap((id) => ROWS.get(id) ?? []));
  listMealsBySource.mockResolvedValue([]);
  saveMeal.mockImplementation(async (_sb, _h, d) => row('saved1', d.ingredients as IngredientLine[], { source_url: d.sourceUrl as string }));
});

describe('addDraftToWeek', () => {
  it('reads people and the drafted meals fresh, and writes every night through one insert', async () => {
    const { sb, ops } = client();
    const res = await addDraftToWeek(sb, opts([draft('tue', 'm1'), draft('wed', 'm3'), { day: 'thu', kind: 'open', why: 'chosen' }]));
    expect(listPeople).toHaveBeenCalledWith(sb, 'h1');
    expect(getMeals.mock.calls[0][1].sort()).toEqual(['m1', 'm3']);
    expect(ops.filter(isUpsert)).toHaveLength(1);
    expect(upserted(ops)).toEqual([[['tue', 'm1'], ['wed', 'm3']]]);
    expect(res.added.map((a) => a.day)).toEqual(['tue', 'wed']);
    expect(res.dropped).toEqual([]);
  });

  it('writes whose pick a night is, and never names someone taken off the household', async () => {
    const { sb, ops } = client();
    const picks = [{ personId: 'p2', mealId: 'm1' }, { personId: 'gone', mealId: 'm3' }];
    await addDraftToWeek(sb, { ...opts([draft('tue', 'm1'), draft('wed', 'm3')]), picks });
    const rows = ops.find(isUpsert)!.payload as { day: string; picked_by?: string }[];
    expect(rows.map((r) => [r.day, r.picked_by])).toEqual([['tue', 'p2'], ['wed', undefined]]);
  });

  it('a person who gained a tree-nut allergy since the draft: that night is not written, and is dropped', async () => {
    listPeople.mockResolvedValue([person('p1'), person('p2', ['tree nuts'])]);
    const { sb, ops } = client();
    const res = await addDraftToWeek(sb, opts([draft('tue', 'm1'), draft('wed', 'm2')]));
    expect(upserted(ops)).toEqual([[['tue', 'm1']]]);
    expect(res.dropped).toEqual(['wed']);
  });

  it('a drafted meal that gained almonds in its ingredients on the other phone is dropped', async () => {
    listPeople.mockResolvedValue([person('p1', ['almonds'])]);
    const edited = row('m1', [line('pasta'), line('sliced almonds')]);
    getMeals.mockImplementation(async (_sb, ids) => ids.flatMap((id) => (id === 'm1' ? edited : (ROWS.get(id) ?? []))));
    const { sb, ops } = client();
    const res = await addDraftToWeek(sb, opts([draft('tue', 'm1'), draft('wed', 'm3')]));
    expect(upserted(ops)).toEqual([[['wed', 'm3']]]);
    expect(res.dropped).toEqual(['tue']);
  });

  it('a drafted meal that gained a swap with an allergen, saved for one person, is dropped', async () => {
    listPeople.mockResolvedValue([person('p1', ['peanuts']), person('p2')]);
    const swapped = row('m3', [line('carrots'), line('onions')], {
      person_changes: [{ personId: 'p2', food: 'onions', action: 'swap', swap: { canonical: 'peanuts', amountPerServing: 1, unit: 'oz', role: 'veg_protein' } }],
    });
    getMeals.mockImplementation(async (_sb, ids) => ids.flatMap((id) => (id === 'm3' ? swapped : (ROWS.get(id) ?? []))));
    const { sb, ops } = client();
    const res = await addDraftToWeek(sb, opts([draft('tue', 'm1'), draft('wed', 'm3')]));
    expect(upserted(ops)).toEqual([[['tue', 'm1']]]);
    expect(res.dropped).toEqual(['wed']);
  });

  it('a drafted meal deleted since the draft is dropped, and the others are still added', async () => {
    const { sb, ops } = client();
    const res = await addDraftToWeek(sb, opts([draft('tue', 'gone'), draft('wed', 'm1'), draft('thu', 'm3')]));
    expect(upserted(ops)).toEqual([[['wed', 'm1'], ['thu', 'm3']]]);
    expect(res.dropped).toEqual(['tue']);
    expect(res.added.map((a) => a.day)).toEqual(['wed', 'thu']);
  });

  it('a night before today is dropped and never read or written; today is still written', async () => {
    const { sb, ops } = client();
    const res = await addDraftToWeek(sb, opts([draft('mon', 'm2'), draft('tue', 'm1')]));
    expect(upserted(ops)).toEqual([[['tue', 'm1']]]);
    expect(res.dropped).toEqual(['mon']);
    expect(getMeals.mock.calls[0][1]).toEqual(['m1']);
  });

  it('a new recipe is checked on its draft against people read fresh', async () => {
    listPeople.mockResolvedValue([person('p1', ['tree nuts'])]);
    const nutty = recipe('Pecan pie', 'https://cook.example.com/pecan', [line('pecans')]);
    const { sb, ops } = client();
    const res = await addDraftToWeek(sb, opts([draft('tue', 'm1'), draft('wed', 'new:https://cook.example.com/pecan', true)], [['new:https://cook.example.com/pecan', nutty]]));
    expect(saveMeal).not.toHaveBeenCalled();
    expect(upserted(ops)).toEqual([[['tue', 'm1']]]);
    expect(res.dropped).toEqual(['wed']);
  });

  it('saves a new recipe once, not as a favorite, with its photo, and plans the saved meal', async () => {
    const r = recipe('Tacos', 'https://cook.example.com/tacos');
    const saved = vi.fn();
    const savedByUrl: Record<string, string> = {};
    const { sb, ops } = client();
    await addDraftToWeek(sb, { ...opts([draft('wed', 'new:https://cook.example.com/tacos', true)], [['new:https://cook.example.com/tacos', r]], savedByUrl), onSaved: saved });
    expect(saveMeal).toHaveBeenCalledTimes(1);
    const sent = saveMeal.mock.calls[0][2];
    expect(sent.isFavorite).toBe(false);
    expect(sent.photo).toEqual(r.photo);
    expect(sent.sourceUrl).toBe('https://cook.example.com/tacos');
    expect(upserted(ops)).toEqual([[['wed', 'saved1']]]);
    expect(saved).toHaveBeenCalledWith('https://cook.example.com/tacos', 'saved1');
    expect(savedByUrl).toEqual({ 'https://cook.example.com/tacos': 'saved1' });
  });

  it('a new-recipe save failure: the others are still added, then it throws with that night as failed, never "left open"', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    saveMeal.mockRejectedValue(new Error('network'));
    const r = recipe('Tacos', 'https://cook.example.com/tacos');
    const { sb, ops } = client();
    const err = await addDraftToWeek(sb, opts([draft('tue', 'm1'), draft('wed', 'new:https://cook.example.com/tacos', true)], [['new:https://cook.example.com/tacos', r]]))
      .then(() => null, (e: unknown) => e);
    expect(err).toBeInstanceOf(SaveFailedError);
    const res = (err as InstanceType<typeof SaveFailedError>).result;
    expect(upserted(ops)).toEqual([[['tue', 'm1']]]);
    expect(res.added.map((a) => a.day)).toEqual(['tue']);
    expect(res.failed).toEqual(['wed']);
    expect(res.dropped).toEqual([]);
  });

  it('a new-recipe save failure with nothing else to add throws too, and writes nothing', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    saveMeal.mockRejectedValue(new Error('network'));
    const r = recipe('Tacos', 'https://cook.example.com/tacos');
    const { sb, ops } = client();
    const err = await addDraftToWeek(sb, opts([draft('wed', 'new:https://cook.example.com/tacos', true)], [['new:https://cook.example.com/tacos', r]]))
      .then(() => null, (e: unknown) => e);
    expect(err).toBeInstanceOf(SaveFailedError);
    expect((err as InstanceType<typeof SaveFailedError>).result).toMatchObject({ added: [], failed: ['wed'], dropped: [] });
    expect(ops.filter(isUpsert)).toHaveLength(0);
  });

  describe('M1: the week as it is now', () => {
    const held = (id: string, day: string, mealId: string, o: { slot?: string; leftover_of?: string | null; servings_override?: number | null } = {}) => ({
      id, week_id: 'w1', household_id: 'h1', day, slot: o.slot ?? 'dinner', meal_id: mealId,
      servings_override: o.servings_override ?? null, leftover_of: o.leftover_of ?? null,
    });
    /** Takes every row it is given, and reads the week back as `week`. */
    const withWeek = (week: ReturnType<typeof held>[]) => stub((op) => {
      if (isUpsert(op)) {
        const rows = op.payload as { day: string; meal_id: string }[];
        return { data: rows.map((r, i) => ({ id: `n${i}`, day: r.day, meal_id: r.meal_id })) };
      }
      if (op.table === 'week_meals' && op.verb === 'select') return { data: week };
      return undefined;
    });

    it('a drafted dinner already cooked on another night is left out; leftovers and other slots do not count', async () => {
      const { sb, ops } = withWeek([
        held('r1', 'wed', 'm1'),
        held('r2', 'sat', 'm3', { leftover_of: 'r0' }),
        held('r3', 'sat', 'm2', { slot: 'lunch' }),
      ]);
      const res = await addDraftToWeek(sb, opts([draft('fri', 'm1'), draft('tue', 'm3'), draft('thu', 'm2')]));
      expect(ops.some((o) => o.table === 'week_meals' && o.verb === 'select' && o.filters.some(([f, k, v]) => f === 'eq' && k === 'week_id' && v === 'w1'))).toBe(true);
      expect(upserted(ops)).toEqual([[['tue', 'm3'], ['thu', 'm2']]]);
      expect(res.dropped).toEqual(['fri']);
    });

    it('a doubled cooking night counts as cooked', async () => {
      const { sb, ops } = withWeek([held('r1', 'wed', 'm1', { servings_override: 8 })]);
      const res = await addDraftToWeek(sb, opts([draft('fri', 'm1')]));
      expect(ops.filter(isUpsert)).toHaveLength(0);
      expect(res.dropped).toEqual(['fri']);
    });

    it('a new recipe whose saved copy is already on another night is left out, and not saved again', async () => {
      listMealsBySource.mockResolvedValue([{ id: 'm3', source_url: 'https://cook.example.com/tacos', times_planned: 1 }]);
      const r = recipe('Tacos', 'https://cook.example.com/tacos');
      const id = 'new:https://cook.example.com/tacos';
      const { sb, ops } = withWeek([held('r1', 'wed', 'm3')]);
      const res = await addDraftToWeek(sb, opts([draft('tue', 'm1'), draft('thu', id, true)], [[id, r]]));
      expect(saveMeal).not.toHaveBeenCalled();
      expect(upserted(ops)).toEqual([[['tue', 'm1']]]);
      expect(res.dropped).toEqual(['thu']);
    });

    it('the same dinner on the same night is left to the insert (already planned), not dropped', async () => {
      const { sb } = withWeek([held('r1', 'tue', 'm1')]);
      const res = await addDraftToWeek(sb, opts([draft('tue', 'm1')]));
      expect(res.dropped).toEqual([]);
    });

    it('a failed week read fails the add: nothing is saved or written', async () => {
      const r = recipe('Tacos', 'https://cook.example.com/tacos');
      const id = 'new:https://cook.example.com/tacos';
      const { sb, ops } = stub((op) => (op.table === 'week_meals' && op.verb === 'select' ? { error: { message: 'offline' } } : undefined));
      await expect(addDraftToWeek(sb, opts([draft('tue', 'm1'), draft('thu', id, true)], [[id, r]]))).rejects.toThrow('offline');
      expect(saveMeal).not.toHaveBeenCalled();
      expect(ops.filter(isUpsert)).toHaveLength(0);
    });
  });

  it('M2: a week read-back that fails after rows went in throws a SaveFailedError carrying them, with no night failed', async () => {
    const { sb } = stub((op) => {
      if (isUpsert(op)) return { data: [{ id: 'n0', day: 'tue', meal_id: 'm1' }] };
      // The read-back asks for the nights the insert did not take; the fresh week read does not.
      if (op.table === 'week_meals' && op.verb === 'select' && op.filters.some(([f]) => f === 'in')) return { error: { message: 'lookup' } };
      return undefined;
    });
    const err = await addDraftToWeek(sb, opts([draft('mon', 'm2'), draft('tue', 'm1'), draft('wed', 'm3')])).then(() => null, (e: unknown) => e);
    expect(err).toBeInstanceOf(SaveFailedError);
    expect((err as InstanceType<typeof SaveFailedError>).result).toEqual({
      added: [{ id: 'n0', day: 'tue', mealId: 'm1' }], skipped: [], alreadyPlanned: [], dropped: ['mon'], failed: [],
    });
  });

  it('a success says no night failed', async () => {
    const { sb } = client();
    const res = await addDraftToWeek(sb, opts([draft('tue', 'm1')]));
    expect(res.failed).toEqual([]);
  });

  it('one recipe on two nights is saved once in one call', async () => {
    const r = recipe('Tacos', 'https://cook.example.com/tacos');
    const id = 'new:https://cook.example.com/tacos';
    const { sb, ops } = client();
    await addDraftToWeek(sb, opts([draft('wed', id, true), draft('thu', id, true)], [[id, r]]));
    expect(saveMeal).toHaveBeenCalledTimes(1);
    expect(upserted(ops)).toEqual([[['wed', 'saved1'], ['thu', 'saved1']]]);
  });

  it('an empty people read is a failed read: nothing is saved or written', async () => {
    listPeople.mockResolvedValue([]);
    const r = recipe('Tacos', 'https://cook.example.com/tacos');
    const { sb, ops } = client();
    await expect(
      addDraftToWeek(sb, opts([draft('tue', 'm2'), draft('wed', 'new:https://cook.example.com/tacos', true)], [['new:https://cook.example.com/tacos', r]])),
    ).rejects.toThrow();
    expect(saveMeal).not.toHaveBeenCalled();
    expect(ops.filter(isUpsert)).toHaveLength(0);
  });

  it('a retry with the same savedByUrl makes no second saveMeal call', async () => {
    const r = recipe('Tacos', 'https://cook.example.com/tacos');
    const savedByUrl: Record<string, string> = {};
    const nights = [draft('wed', 'new:https://cook.example.com/tacos', true)];
    const fresh: [string, RecipeDraft][] = [['new:https://cook.example.com/tacos', r]];
    const first = client(true);
    await expect(addDraftToWeek(first.sb, opts(nights, fresh, savedByUrl))).rejects.toThrow('network');
    expect(saveMeal).toHaveBeenCalledTimes(1);

    const savedRow = row('saved1', r.ingredients, { source_url: r.sourceUrl });
    getMeals.mockImplementation(async (_sb, ids) => ids.flatMap((id) => (id === 'saved1' ? savedRow : (ROWS.get(id) ?? []))));
    // The other phone's read would also find it; savedByUrl answers first, so it is never needed.
    const second = client();
    await addDraftToWeek(second.sb, opts(nights, fresh, savedByUrl));
    expect(saveMeal).toHaveBeenCalledTimes(1);
    expect(upserted(second.ops)).toEqual([[['wed', 'saved1']]]);
  });

  it('a savedByUrl meal deleted since is not reused, so a retry never fails for good', async () => {
    const r = recipe('Tacos', 'https://cook.example.com/tacos');
    const savedByUrl: Record<string, string> = { 'https://cook.example.com/tacos': 'deleted1' };
    const { sb, ops } = client();
    await addDraftToWeek(sb, opts([draft('wed', 'new:https://cook.example.com/tacos', true)], [['new:https://cook.example.com/tacos', r]], savedByUrl));
    expect(saveMeal).toHaveBeenCalledTimes(1);
    expect(upserted(ops)).toEqual([[['wed', 'saved1']]]);
    expect(savedByUrl).toEqual({ 'https://cook.example.com/tacos': 'saved1' });
  });

  it('a saved meal with the same link, spelled another way, is reused with no saveMeal', async () => {
    const r = recipe('Tacos', 'https://cook.example.com/tacos');
    listMealsBySource.mockResolvedValue([{ id: 'other1', source_url: 'http://www.cook.example.com/tacos/', times_planned: 0 }]);
    const other = row('other1', r.ingredients, { source_url: 'http://www.cook.example.com/tacos/' });
    getMeals.mockImplementation(async (_sb, ids) => ids.flatMap((id) => (id === 'other1' ? other : (ROWS.get(id) ?? []))));
    const saved = vi.fn();
    const { sb, ops } = client();
    await addDraftToWeek(sb, { ...opts([draft('wed', 'new:https://cook.example.com/tacos', true)], [['new:https://cook.example.com/tacos', r]]), onSaved: saved });
    expect(listMealsBySource).toHaveBeenCalledTimes(1);
    expect(saveMeal).not.toHaveBeenCalled();
    expect(upserted(ops)).toEqual([[['wed', 'other1']]]);
    expect(saved).toHaveBeenCalledWith('https://cook.example.com/tacos', 'other1');
  });

  it('a reused saved copy that gained an allergen on the other phone is dropped, and not saved again', async () => {
    listPeople.mockResolvedValue([person('p1', ['tree nuts'])]);
    const r = recipe('Tacos', 'https://cook.example.com/tacos');
    listMealsBySource.mockResolvedValue([{ id: 'other1', source_url: 'https://cook.example.com/tacos', times_planned: 0 }]);
    const other = row('other1', [...r.ingredients, line('walnuts')], { source_url: 'https://cook.example.com/tacos' });
    getMeals.mockImplementation(async (_sb, ids) => ids.flatMap((id) => (id === 'other1' ? other : (ROWS.get(id) ?? []))));
    const { sb, ops } = client();
    const res = await addDraftToWeek(sb, opts([draft('wed', 'new:https://cook.example.com/tacos', true)], [['new:https://cook.example.com/tacos', r]]));
    expect(saveMeal).not.toHaveBeenCalled();
    expect(upserted(ops)).toEqual([]);
    expect(res.dropped).toEqual(['wed']);
    expect(res.added).toEqual([]);
  });

  it('a new-recipe night with no draft on the phone is dropped', async () => {
    const { sb, ops } = client();
    const res = await addDraftToWeek(sb, opts([draft('tue', 'm1'), draft('wed', 'new:https://cook.example.com/gone', true)]));
    expect(saveMeal).not.toHaveBeenCalled();
    expect(upserted(ops)).toEqual([[['tue', 'm1']]]);
    expect(res.dropped).toEqual(['wed']);
  });

  it('calls addWeekMeals once, and its error reaches the caller', async () => {
    const { sb, ops } = client(true);
    await expect(addDraftToWeek(sb, opts([draft('tue', 'm1'), draft('wed', 'm3')]))).rejects.toThrow('network');
    expect(ops.filter(isUpsert)).toHaveLength(1);
  });

  it('a failed fresh read fails the whole add, so nothing is written on old data', async () => {
    listPeople.mockRejectedValue(new Error('offline'));
    const { sb, ops } = client();
    await expect(addDraftToWeek(sb, opts([draft('tue', 'm1')]))).rejects.toThrow('offline');
    expect(ops.filter(isUpsert)).toHaveLength(0);
  });
});
