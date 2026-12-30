import { describe, expect, it } from 'vitest';
import type { WeekMeal } from '@/lib/db/rows';
import {
  DinnerChangedError,
  DinnerGoneError,
  NightTakenError,
  cookDouble,
  copyWeek,
  moveLeftover,
  removeLeftover,
  setWeekMeal,
  undoCopy,
  usualAmount,
} from '@/lib/db/queries/weeks';
import { stub, type Op } from '../helpers/sb-stub';

const row = (id: string, day: string, o: Partial<WeekMeal> = {}): WeekMeal => ({
  id,
  created_at: '2026-11-26T00:00:00Z',
  household_id: 'h1',
  week_id: 'w1',
  day,
  slot: 'dinner',
  meal_id: 'm-' + id,
  servings_override: null,
  updated_by: null,
  leftover_of: null,
  picked_by: null,
  prep_done: [],
  ...o,
});

const cook = row('cook', 'wed', { servings_override: null });
const brief = (o: Op) => [o.verb, o.payload, o.filters.filter(([f]) => f === 'eq' || f === 'in' || f === 'not')];
const err = (message: string, code?: string) => ({ error: { message, code } });

describe('cookDouble', () => {
  it('doubles, then inserts the leftovers night (never an upsert)', async () => {
    const { sb, ops } = stub();
    await cookDouble(sb, cook, 7.6, 'fri');
    expect(ops.map(brief)).toEqual([
      ['update', { servings_override: 7.6 }, [['eq', 'id', 'cook']]],
      ['select', undefined, [['eq', 'leftover_of', 'cook']]],
      ['insert', { household_id: 'h1', week_id: 'w1', day: 'fri', slot: 'dinner', meal_id: 'm-cook', servings_override: 0, leftover_of: 'cook' }, []],
    ]);
    expect(ops.some((o) => o.verb === 'upsert')).toBe(false);
  });

  it.each([0, -1, Number.NaN])('refuses %s servings and writes nothing', async (servings) => {
    const { sb, ops } = stub();
    await expect(cookDouble(sb, cook, servings, 'fri')).rejects.toThrow();
    expect(ops).toEqual([]);
  });

  const existing = row('left', 'fri', { leftover_of: 'cook', meal_id: 'm-cook', servings_override: 0 });
  const withRow = (op: Op) => (op.verb === 'select' ? { data: existing } : undefined);

  it('moves an existing leftovers night', async () => {
    const { sb, ops } = stub(withRow);
    await cookDouble(sb, cook, 7.6, 'sat');
    expect(ops.slice(2).map(brief)).toEqual([['update', { day: 'sat' }, [['eq', 'id', 'left']]]]);
    expect(ops.some((o) => o.verb === 'insert')).toBe(false);
  });
  it('writes nothing more when the night is unchanged', async () => {
    const { sb, ops } = stub(withRow);
    await cookDouble(sb, cook, 7.6, 'fri');
    expect(ops).toHaveLength(2);
  });
  it('clears the leftovers night with null', async () => {
    const { sb, ops } = stub(withRow);
    await cookDouble(sb, cook, 7.6, null);
    expect(ops.slice(2).map(brief)).toEqual([['delete', undefined, [['eq', 'id', 'left']]]]);
  });
  it('with null and no row, only doubles', async () => {
    const { sb, ops } = stub();
    await cookDouble(sb, cook, 7.6, null);
    expect(ops).toHaveLength(2);
  });
  it('turns a unique violation on insert into NightTakenError, after the double was written', async () => {
    const { sb, ops } = stub((op) => (op.verb === 'insert' ? err('dup', '23505') : undefined));
    await expect(cookDouble(sb, cook, 7.6, 'fri')).rejects.toBeInstanceOf(NightTakenError);
    expect(ops[0].verb).toBe('update');
  });
  it('turns a unique violation on move into NightTakenError', async () => {
    const { sb } = stub((op) => (op.verb === 'select' ? { data: existing } : op.verb === 'update' && (op.payload as { day?: string }).day ? err('dup', '23505') : undefined));
    await expect(cookDouble(sb, cook, 7.6, 'sat')).rejects.toBeInstanceOf(NightTakenError);
  });
  it('stops when the first update fails', async () => {
    const { sb, ops } = stub(() => err('boom'));
    await expect(cookDouble(sb, cook, 7.6, 'fri')).rejects.toThrow('boom');
    expect(ops).toHaveLength(1);
  });
  it('stops when the lookup fails', async () => {
    const { sb, ops } = stub((op) => (op.verb === 'select' ? err('lookup') : undefined));
    await expect(cookDouble(sb, cook, 7.6, 'fri')).rejects.toThrow('lookup');
    expect(ops).toHaveLength(2);
  });
  it('rejects with a plain Error on another insert failure', async () => {
    const { sb } = stub((op) => (op.verb === 'insert' ? err('nope', '42501') : undefined));
    const e = await cookDouble(sb, cook, 7.6, 'fri').catch((x) => x);
    expect(e).toBeInstanceOf(Error);
    expect(e).not.toBeInstanceOf(NightTakenError);
  });
});

describe('cookDouble with the stricter database', () => {
  const existing = row('left', 'fri', { leftover_of: 'cook', meal_id: 'm-cook', servings_override: 0 });

  it('cook double again with a lower amount writes the amount first, then puts the night back', async () => {
    // the database drops the leftovers night when its cooking night is lowered, so the read finds none
    const { sb, ops } = stub();
    await cookDouble(sb, cook, 5.6, 'fri');
    expect(ops.map((o) => o.verb)).toEqual(['update', 'select', 'insert']);
    expect(ops[0].payload).toEqual({ servings_override: 5.6 });
  });
  it('says the dinner changed when the database refuses the link', async () => {
    const { sb } = stub((op) => (op.verb === 'insert' ? err('leftovers must follow', '23514') : undefined));
    await expect(cookDouble(sb, cook, 7.6, 'fri')).rejects.toBeInstanceOf(DinnerChangedError);
    await expect(cookDouble(sb, cook, 7.6, 'fri')).rejects.toThrow('That dinner changed on the other phone. Try again.');
  });
  it('says the dinner is gone when the cooking night is not there', async () => {
    const { sb, ops } = stub((op) => (op.verb === 'update' ? { data: [] } : undefined));
    await expect(cookDouble(sb, cook, 7.6, 'fri')).rejects.toBeInstanceOf(DinnerGoneError);
    await expect(cookDouble(sb, cook, 7.6, 'fri')).rejects.toThrow('That dinner is gone.');
    expect(ops).toHaveLength(2);
  });
  it('moves the other phone’s leftovers night once when both phones add one (last tap wins)', async () => {
    let reads = 0;
    const { sb, ops } = stub((op) => {
      if (op.verb === 'insert') return err('duplicate key value violates unique constraint "week_meals_one_leftover"', '23505');
      if (op.verb === 'select') return reads++ === 0 ? { data: null } : { data: existing };
      return undefined;
    });
    await cookDouble(sb, cook, 7.6, 'sat');
    expect(ops.map(brief).map((b) => b[0])).toEqual(['update', 'select', 'insert', 'select', 'update']);
    expect(ops[4].payload).toEqual({ day: 'sat' });
  });
  it('writes nothing more when the other phone already chose the same night', async () => {
    let reads = 0;
    const { sb, ops } = stub((op) => {
      if (op.verb === 'insert') return err('violates "week_meals_one_leftover"', '23505');
      if (op.verb === 'select') return reads++ === 0 ? { data: null } : { data: existing };
      return undefined;
    });
    await cookDouble(sb, cook, 7.6, 'fri');
    expect(ops).toHaveLength(4);
  });
  it('still says night taken for the night index', async () => {
    const { sb } = stub((op) => (op.verb === 'insert' ? err('violates "week_meals_week_id_day_slot_key"', '23505') : undefined));
    await expect(cookDouble(sb, cook, 7.6, 'fri')).rejects.toBeInstanceOf(NightTakenError);
  });
  it('refuses to double a leftovers night, before any write', async () => {
    const { sb, ops } = stub();
    await expect(cookDouble(sb, existing, 7.6, 'sat')).rejects.toThrow();
    expect(ops).toHaveLength(0);
  });
});

describe('moveLeftover with the stricter database', () => {
  it('says the dinner changed on a check violation', async () => {
    await expect(moveLeftover(stub(() => err('x', '23514')).sb, 'left', 'sat')).rejects.toBeInstanceOf(DinnerChangedError);
  });
  it('says the dinner is gone when no row was updated', async () => {
    await expect(moveLeftover(stub(() => ({ data: [] })).sb, 'left', 'sat')).rejects.toBeInstanceOf(DinnerGoneError);
  });
});

describe('moveLeftover', () => {
  it('updates the day', async () => {
    const { sb, ops } = stub();
    await moveLeftover(sb, 'left', 'sat');
    expect(ops.map(brief)).toEqual([['update', { day: 'sat' }, [['eq', 'id', 'left']]]]);
  });
  it('maps a unique violation, and rethrows others', async () => {
    await expect(moveLeftover(stub(() => err('dup', '23505')).sb, 'left', 'sat')).rejects.toBeInstanceOf(NightTakenError);
    const e = await moveLeftover(stub(() => err('boom')).sb, 'left', 'sat').catch((x) => x);
    expect(e).toBeInstanceOf(Error);
    expect(e).not.toBeInstanceOf(NightTakenError);
  });
});

describe('removeLeftover', () => {
  const left = row('left', 'fri', { leftover_of: 'cook' });
  it('is one write: clearing the cooking night, which takes its leftovers night off in the database', async () => {
    const { sb, ops } = stub();
    await removeLeftover(sb, left);
    expect(ops.map(brief)).toEqual([['update', { servings_override: null }, [['eq', 'id', 'cook']]]]);
    expect(ops[0].filters).toContainEqual(['select', 'id']);
  });
  it('rejects when the write fails', async () => {
    const { sb } = stub(() => err('boom'));
    await expect(removeLeftover(sb, left)).rejects.toThrow('boom');
  });
  it('says the dinner is gone when the cooking night changed no row', async () => {
    const { sb } = stub(() => ({ data: [] }));
    await expect(removeLeftover(sb, left)).rejects.toBeInstanceOf(DinnerGoneError);
  });
  it('refuses a row that is not a leftovers night', async () => {
    const { sb, ops } = stub();
    await expect(removeLeftover(sb, row('x', 'fri'))).rejects.toThrow();
    expect(ops).toHaveLength(0);
  });
});

describe('usualAmount', () => {
  it('is one write: clearing the override, which takes any leftovers night off in the database', async () => {
    const { sb, ops } = stub();
    await usualAmount(sb, cook);
    expect(ops.map(brief)).toEqual([['update', { servings_override: null }, [['eq', 'id', 'cook']]]]);
    expect(ops[0].filters).toContainEqual(['select', 'id']);
  });
  it('says the dinner is gone when it changed no row', async () => {
    const { sb } = stub(() => ({ data: [] }));
    await expect(usualAmount(sb, cook)).rejects.toBeInstanceOf(DinnerGoneError);
  });
});

describe('setWeekMeal', () => {
  it('writes an ordinary dinner', async () => {
    const { sb, ops } = stub((op) =>
      op.table === 'weeks' ? { data: { household_id: 'h1', households: { slots: ['dinner'] } } } : op.verb === 'select' && op.table === 'week_meals' ? { data: null } : op.table === 'meals' ? { data: [] } : undefined,
    );
    await setWeekMeal(sb, 'w1', 'mon', 'dinner', 'm1', 5.8);
    const up = ops.find((o) => o.verb === 'upsert')!;
    expect(up.payload).toEqual({ household_id: 'h1', week_id: 'w1', day: 'mon', slot: 'dinner', meal_id: 'm1', servings_override: 5.8, leftover_of: null });
  });
});

describe('copyWeek', () => {
  const ALL = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  const srcWed = row('s-wed', 'wed', { week_id: 'src', meal_id: 'mA', servings_override: 7.6 });
  const srcFri = row('s-fri', 'fri', { week_id: 'src', meal_id: 'mA', servings_override: 0, leftover_of: 's-wed' });
  const srcMon = row('s-mon', 'mon', { week_id: 'src', meal_id: 'mB' });
  const dstMon = row('d-mon', 'mon', { week_id: 'dst', meal_id: 'mOther' });
  const dstFri = row('d-fri', 'fri', { week_id: 'dst', meal_id: 'mC' });

  type Row = { day: string; slot: string; meal_id: string; servings_override: number | null; leftover_of: string | null };
  /** `lost`: nights the other phone filled between the read and the write. */
  function run(source: WeekMeal[], target: WeekMeal[], o: { lost?: string[]; linkFails?: boolean } = {}) {
    return stub((op) => {
      const wk = op.filters.find(([f, c]) => f === 'eq' && c === 'week_id')?.[2];
      if (op.table === 'week_meals' && op.verb === 'select') return { data: wk === 'src' ? source : target };
      if (op.table === 'week_meals' && op.verb === 'upsert') {
        const rows = op.payload as Row[];
        if (rows[0].leftover_of) return o.linkFails ? err('nope') : undefined;
        return { data: rows.filter((r) => !o.lost?.includes(r.day)).map((r) => ({ id: 'new-' + r.day, day: r.day, slot: r.slot, meal_id: r.meal_id })) };
      }
      if (op.table === 'meals' && op.verb === 'select') return { data: [{ id: 'mA', times_planned: 1 }, { id: 'mB', times_planned: 1 }] };
      return undefined;
    });
  }
  const upserts = (ops: Op[]) => ops.filter((o) => o.table === 'week_meals' && o.verb === 'upsert').map((o) => o.payload as Row[]);
  const deletes = (ops: Op[]) => ops.filter((o) => o.verb === 'delete');

  it('fills open nights only: a planned dinner stays and nothing is deleted', async () => {
    const { sb, ops } = run([srcWed, srcFri, srcMon], [dstMon]);
    const added = await copyWeek(sb, 'src', 'dst', ALL);
    expect(added).toEqual([{ id: 'new-wed', mealId: 'mA' }]);
    expect(upserts(ops)[0].map((r) => r.day)).toEqual(['wed']);
    expect(deletes(ops)).toEqual([]);
  });

  it('keeps a doubled dinner and links its leftovers night to the new row', async () => {
    const { sb, ops } = run([srcWed, srcFri], []);
    await copyWeek(sb, 'src', 'dst', ALL);
    const [cooked, linked] = upserts(ops);
    expect(cooked[0]).toMatchObject({ day: 'wed', servings_override: 7.6, leftover_of: null });
    expect(linked).toEqual([
      { household_id: 'h1', week_id: 'dst', day: 'fri', slot: 'dinner', meal_id: 'mA', servings_override: 0, leftover_of: 'new-wed' },
    ]);
  });

  it('skips nights that have passed', async () => {
    const { sb, ops } = run([srcMon, srcWed], []);
    await copyWeek(sb, 'src', 'dst', ['wed', 'thu', 'fri', 'sat']);
    expect(upserts(ops)[0].map((r) => r.day)).toEqual(['wed']);
  });

  it('cooks the usual amount when the leftovers night is taken', async () => {
    const { sb, ops } = run([srcWed, srcFri], [dstFri]);
    await copyWeek(sb, 'src', 'dst', ALL);
    expect(upserts(ops)).toHaveLength(1);
    expect(upserts(ops)[0][0]).toMatchObject({ day: 'wed', servings_override: null });
  });

  it('leaves a leftovers night out when its cooking night has passed or is gone', async () => {
    const passed = run([srcWed, srcFri], []);
    expect(await copyWeek(passed.sb, 'src', 'dst', ['thu', 'fri', 'sat'])).toEqual([]);
    expect(upserts(passed.ops)).toEqual([]);
    const gone = run([srcFri, srcMon], []);
    await copyWeek(gone.sb, 'src', 'dst', ALL);
    expect(upserts(gone.ops)).toHaveLength(1);
  });

  it('reports only what it added when the other phone fills a night first', async () => {
    const { sb, ops } = run([srcMon, srcWed, srcFri], [], { lost: ['wed'] });
    expect(await copyWeek(sb, 'src', 'dst', ALL)).toEqual([{ id: 'new-mon', mealId: 'mB' }]);
    expect(upserts(ops)).toHaveLength(1); // no leftovers of a dinner that was not copied
  });

  it('takes its own dinners off again when the leftovers night fails', async () => {
    const { sb, ops } = run([srcWed, srcFri], [], { linkFails: true });
    await expect(copyWeek(sb, 'src', 'dst', ALL)).rejects.toThrow('nope');
    expect(deletes(ops).map((o) => o.filters)).toEqual([[['in', 'id', ['new-wed']]]]);
  });

  it('does nothing for an empty source', async () => {
    const { sb, ops } = run([], [dstMon]);
    expect(await copyWeek(sb, 'src', 'dst', ALL)).toEqual([]);
    expect(ops.every((o) => o.verb === 'select')).toBe(true);
  });
});

describe('undoCopy', () => {
  it('takes off only the rows it added, and only while they still hold the same meal', async () => {
    const { sb, ops } = stub();
    await undoCopy(sb, [{ id: 'new-wed', mealId: 'mA' }]);
    expect(ops.map((o) => [o.verb, o.filters])).toEqual([['delete', [['eq', 'id', 'new-wed'], ['eq', 'meal_id', 'mA']]]]);
  });
});
