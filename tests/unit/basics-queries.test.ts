import { describe, expect, it } from 'vitest';
import { listBasics, readDaysOff, readSlots, saveBasic, setDayOff, toBasic } from '@/lib/db/queries/basics';
import type { BasicRow } from '@/lib/db/rows';
import type { Pick } from '@/lib/domain/basics';
import { stub, type Op } from '../helpers/sb-stub';

const H = 'house-1';
const W = 'week-1';
const filter = (op: Op, name: string) => op.filters.filter(([f]) => f === name).map(([, ...args]) => args);

const toast: Pick = { key: 'toast', name: 'Toast', kind: 'main', foods: [{ canonical: 'bread', amount: 2, unit: 'each', role: 'bakery' }] };
const row = (o: Partial<BasicRow> = {}): BasicRow => ({
  id: 'b1',
  created_at: '2026-12-01T00:00:00Z',
  household_id: H,
  slot: 'breakfast',
  person_id: null,
  days: ['mon', 'tue'],
  picks: [toast] as unknown as BasicRow['picks'],
  ...o,
});

describe('toBasic', () => {
  it('cleans junk days and picks', () => {
    const b = toBasic(row({ days: ['fri', 'someday', 'mon', 'mon'], picks: [toast, { nope: 1 }, 'x'] as never }));
    expect(b.days).toEqual(['mon', 'fri']);
    expect(b.picks).toEqual([toast]);
    expect(b).toMatchObject({ id: 'b1', slot: 'breakfast', personId: null });
  });
  it('gives no picks for a picks value that is not a list', () => {
    expect(toBasic(row({ picks: {} as never })).picks).toEqual([]);
  });
});

describe('listBasics', () => {
  it('puts the breakfast first, then the lunchboxes oldest first', async () => {
    const { sb, ops } = stub(() => ({
      data: [row({ id: 'l1', slot: 'lunch', person_id: 'p1' }), row({ id: 'b1' }), row({ id: 'l2', slot: 'lunch', person_id: 'p2' })],
    }));
    expect((await listBasics(sb, H)).map((b) => b.id)).toEqual(['b1', 'l1', 'l2']);
    expect(ops[0].table).toBe('basics');
    expect(filter(ops[0], 'eq')).toEqual([['household_id', H]]);
    expect(filter(ops[0], 'order').map(([c]) => c)).toEqual(['created_at', 'id']);
  });
  it('throws a read error', async () => {
    const { sb } = stub(() => ({ error: { message: 'boom' } }));
    await expect(listBasics(sb, H)).rejects.toThrow('boom');
  });
});

describe('saveBasic', () => {
  const lunch = { slot: 'lunch' as const, personId: 'p1', days: ['fri', 'mon'] as never, picks: [toast, { junk: true }] as never };

  it('inserts when there is no row, with the picks and days cleaned', async () => {
    const { sb, ops } = stub((op) => {
      if (op.verb === 'select') return { data: null };
      if (op.verb === 'insert') return { data: [row({ id: 'n1', slot: 'lunch', person_id: 'p1', days: ['mon', 'fri'] })] };
    });
    const saved = await saveBasic(sb, H, lunch);
    expect(saved).toMatchObject({ id: 'n1', slot: 'lunch', personId: 'p1' });
    const insert = ops.find((o) => o.verb === 'insert');
    expect(insert?.payload).toEqual({ household_id: H, slot: 'lunch', person_id: 'p1', days: ['mon', 'fri'], picks: [toast] });
    expect(filter(ops[0], 'eq')).toEqual([['household_id', H], ['person_id', 'p1']]);
  });
  it('finds the breakfast by household and slot, and never sends a person for it', async () => {
    const { sb, ops } = stub((op) => (op.verb === 'select' ? { data: null } : { data: [row()] }));
    await saveBasic(sb, H, { slot: 'breakfast', personId: 'p1', days: ['mon'], picks: [toast] });
    expect(filter(ops[0], 'eq')).toEqual([['household_id', H], ['slot', 'breakfast']]);
    expect((ops.find((o) => o.verb === 'insert')?.payload as { person_id: unknown }).person_id).toBeNull();
  });
  it('updates by id when there is a row', async () => {
    const { sb, ops } = stub((op) => (op.verb === 'select' ? { data: { id: 'b1' } } : { data: [row({ days: ['mon', 'fri'] })] }));
    const saved = await saveBasic(sb, H, { slot: 'breakfast', personId: null, days: ['mon', 'fri'], picks: [toast] });
    expect(saved.days).toEqual(['mon', 'fri']);
    expect(ops.some((o) => o.verb === 'insert')).toBe(false);
    const update = ops.find((o) => o.verb === 'update');
    expect(update?.payload).toEqual({ days: ['mon', 'fri'], picks: [toast] });
    expect(filter(update as Op, 'eq')).toContainEqual(['id', 'b1']);
  });
  it('reads again and updates when the insert answers 23505 (the other phone saved first)', async () => {
    let finds = 0;
    const { sb, ops } = stub((op) => {
      if (op.verb === 'select') return { data: ++finds === 1 ? null : { id: 'theirs' } };
      if (op.verb === 'insert') return { error: { message: 'dup', code: '23505' } };
      return { data: [row({ id: 'theirs' })] };
    });
    expect((await saveBasic(sb, H, lunch)).id).toBe('theirs');
    expect(ops.map((o) => o.verb)).toEqual(['select', 'insert', 'select', 'update']);
    expect(filter(ops[3], 'eq')).toContainEqual(['id', 'theirs']);
  });
  it('throws another insert error as it is', async () => {
    const { sb } = stub((op) => (op.verb === 'select' ? { data: null } : { error: { message: 'boom', code: '23503' } }));
    await expect(saveBasic(sb, H, lunch)).rejects.toThrow('boom');
  });
  it('throws "That didn’t save." when an update changes no row', async () => {
    const { sb } = stub((op) => (op.verb === 'select' ? { data: { id: 'b1' } } : { data: [] }));
    await expect(saveBasic(sb, H, lunch)).rejects.toThrow('That didn’t save.');
  });
  it('throws "That didn’t save." when an insert returns no row', async () => {
    const { sb } = stub((op) => (op.verb === 'select' ? { data: null } : { data: [] }));
    await expect(saveBasic(sb, H, lunch)).rejects.toThrow('That didn’t save.');
  });
});

describe('setDayOff', () => {
  it('writes the whole list in sun…sat order and returns what the database then has', async () => {
    let list = ['fri'];
    const { sb, ops } = stub((op) => {
      if (op.verb === 'update') {
        list = (op.payload as { days_off: string[] }).days_off;
        return { data: [{ id: W }] };
      }
      return { data: { days_off: list } };
    });
    expect(await setDayOff(sb, W, 'thu', true)).toEqual(['thu', 'fri']);
    const update = ops.find((o) => o.verb === 'update') as Op;
    expect(update.table).toBe('weeks');
    expect(update.payload).toEqual({ days_off: ['thu', 'fri'] });
    expect(filter(update, 'eq')).toEqual([['id', W]]);
    expect(filter(update, 'select')).toEqual([['id']]);
  });
  it('takes a day off the list', async () => {
    let list = ['thu', 'fri'];
    const { sb } = stub((op) => {
      if (op.verb === 'update') {
        list = (op.payload as { days_off: string[] }).days_off;
        return { data: [{ id: W }] };
      }
      return { data: { days_off: list } };
    });
    expect(await setDayOff(sb, W, 'thu', false)).toEqual(['fri']);
  });
  it('tries once more when the check read lacks the day, then throws', async () => {
    const { sb, ops } = stub((op) => (op.verb === 'update' ? { data: [{ id: W }] } : { data: { days_off: ['fri'] } }));
    await expect(setDayOff(sb, W, 'thu', true)).rejects.toThrow('That didn’t save.');
    expect(ops.filter((o) => o.verb === 'update')).toHaveLength(2);
  });
  it('holds after the second try when the first was undone', async () => {
    let reads = 0;
    const { sb, ops } = stub((op) => {
      if (op.verb === 'update') return { data: [{ id: W }] };
      reads++;
      return { data: { days_off: reads <= 3 ? ['fri'] : ['thu', 'fri'] } };
    });
    expect(await setDayOff(sb, W, 'thu', true)).toEqual(['thu', 'fri']);
    expect(ops.filter((o) => o.verb === 'update')).toHaveLength(2);
  });
  it('throws when an update changes no row', async () => {
    const { sb } = stub((op) => (op.verb === 'update' ? { data: [] } : { data: { days_off: [] } }));
    await expect(setDayOff(sb, W, 'thu', true)).rejects.toThrow('That didn’t save.');
  });
  it('throws a read error', async () => {
    const { sb } = stub(() => ({ error: { message: 'boom' } }));
    await expect(readDaysOff(sb, W)).rejects.toThrow('boom');
  });
});

describe('readSlots', () => {
  it('returns the row’s slots', async () => {
    const { sb, ops } = stub(() => ({ data: { slots: ['dinner', 'lunch'] } }));
    expect(await readSlots(sb, H)).toEqual(['dinner', 'lunch']);
    expect(ops[0].table).toBe('households');
    expect(filter(ops[0], 'eq')).toEqual([['id', H]]);
  });
  it('gives ["dinner"] for a null', async () => {
    const { sb } = stub(() => ({ data: { slots: null } }));
    expect(await readSlots(sb, H)).toEqual(['dinner']);
  });
  it('throws on an error', async () => {
    const { sb } = stub(() => ({ error: { message: 'boom' } }));
    await expect(readSlots(sb, H)).rejects.toThrow('boom');
  });
});
