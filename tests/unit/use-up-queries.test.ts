import { describe, expect, it } from 'vitest';
import { addUseUp, listUseUp, removeUseUp } from '@/lib/db/queries/use-up';
import { stub, type Op } from '../helpers/sb-stub';

const W = 'week-1';
const H = 'house-1';
const filter = (op: Op, name: string) => op.filters.filter(([f]) => f === name).map(([, ...args]) => args);

describe('listUseUp', () => {
  it('reads this week’s foods oldest first: created_at, then id', async () => {
    const { sb, ops } = stub(() => ({ data: [{ food: 'zucchini' }, { food: 'brie' }] }));
    expect(await listUseUp(sb, W)).toEqual(['zucchini', 'brie']);
    expect(ops).toHaveLength(1);
    expect(ops[0].table).toBe('week_use_up');
    expect(ops[0].verb).toBe('select');
    expect(filter(ops[0], 'eq')).toEqual([['week_id', W]]);
    expect(filter(ops[0], 'order').map(([col]) => col)).toEqual(['created_at', 'id']);
  });
  it('throws a read error', async () => {
    const { sb } = stub(() => ({ error: { message: 'boom' } }));
    await expect(listUseUp(sb, W)).rejects.toThrow('boom');
  });
});

describe('addUseUp', () => {
  it('inserts { household_id, week_id, food } and asks for the id back', async () => {
    const { sb, ops } = stub(() => ({ data: [{ id: 'u1' }] }));
    expect(await addUseUp(sb, { householdId: H, weekId: W, food: 'zucchini' })).toBe('added');
    expect(ops).toHaveLength(1);
    expect(ops[0].table).toBe('week_use_up');
    expect(ops[0].verb).toBe('insert');
    expect(ops[0].payload).toEqual({ household_id: H, week_id: W, food: 'zucchini' });
    expect(filter(ops[0], 'select')).toEqual([['id']]);
  });
  it('a repeat (23505) is "there"', async () => {
    const { sb } = stub(() => ({ error: { code: '23505', message: 'duplicate key value violates unique constraint' } }));
    expect(await addUseUp(sb, { householdId: H, weekId: W, food: 'zucchini' })).toBe('there');
  });
  it('the 13th food (23514, use_up_full) is "full"', async () => {
    const { sb } = stub(() => ({ error: { code: '23514', message: 'use_up_full' } }));
    expect(await addUseUp(sb, { householdId: H, weekId: W, food: 'zucchini' })).toBe('full');
  });
  it('rethrows any other check failure', async () => {
    const { sb } = stub(() => ({ error: { code: '23514', message: 'new row violates check constraint' } }));
    await expect(addUseUp(sb, { householdId: H, weekId: W, food: 'zucchini' })).rejects.toThrow('new row violates check constraint');
  });
  it('rethrows any other error', async () => {
    const { sb } = stub(() => ({ error: { code: '42501', message: 'permission denied' } }));
    await expect(addUseUp(sb, { householdId: H, weekId: W, food: 'zucchini' })).rejects.toThrow('permission denied');
  });
  it('no row back did not save', async () => {
    const { sb } = stub(() => ({ data: [] }));
    await expect(addUseUp(sb, { householdId: H, weekId: W, food: 'zucchini' })).rejects.toThrow('That didn’t save.');
  });
});

describe('removeUseUp', () => {
  // One delete per food, matched with eq: PostgREST's `in` list cannot carry a food with a double quote in it.
  it('deletes each food on week_id and its own food, and asks for it back', async () => {
    const { sb, ops } = stub((op) => (op.verb === 'delete' ? { data: [{ food: String(filter(op, 'eq')[1]?.[1]) }] } : undefined));
    await removeUseUp(sb, W, ['zucchini', 'baby zucchini']);
    expect(ops).toHaveLength(2);
    for (const op of ops) {
      expect(op.table).toBe('week_use_up');
      expect(op.verb).toBe('delete');
      expect(filter(op, 'in')).toEqual([]);
      expect(filter(op, 'select')).toEqual([['food']]);
    }
    expect(ops.map((op) => filter(op, 'eq'))).toEqual([
      [['week_id', W], ['food', 'zucchini']],
      [['week_id', W], ['food', 'baby zucchini']],
    ]);
  });
  it('removes a food with a double quote and brackets in it, matched whole, never through an in list', async () => {
    const food = '6" tortillas (soft)';
    const { sb, ops } = stub((op) => (op.verb === 'delete' ? { data: [{ food }] } : undefined));
    await expect(removeUseUp(sb, W, [food])).resolves.toBeUndefined();
    expect(ops).toHaveLength(1);
    expect(filter(ops[0], 'in')).toEqual([]);
    expect(filter(ops[0], 'eq')).toEqual([['week_id', W], ['food', food]]);
  });
  it('a food starting with a double quote that the delete missed and the read-back still finds did not save', async () => {
    const food = '"crusty" bread';
    const { sb, ops } = stub((op) => (op.verb === 'delete' ? { data: [] } : { data: [{ food }] }));
    await expect(removeUseUp(sb, W, [food])).rejects.toThrow('That didn’t save.');
    expect(ops.map((o) => o.verb)).toEqual(['delete', 'select']);
    for (const op of ops) {
      expect(filter(op, 'in')).toEqual([]);
      expect(filter(op, 'eq')).toEqual([['week_id', W], ['food', food]]);
    }
  });
  it('nothing deleted and the food already gone (the other phone took it off) is fine', async () => {
    const { sb, ops } = stub((op) => (op.verb === 'delete' ? { data: [] } : { data: [] }));
    await expect(removeUseUp(sb, W, ['zucchini'])).resolves.toBeUndefined();
    expect(ops.map((o) => o.verb)).toEqual(['delete', 'select']);
    expect(filter(ops[1], 'eq')).toEqual([['week_id', W], ['food', 'zucchini']]);
    expect(filter(ops[1], 'in')).toEqual([]);
  });
  it('nothing deleted and the food still there did not save', async () => {
    const { sb } = stub((op) => (op.verb === 'delete' ? { data: [] } : { data: [{ food: 'zucchini' }] }));
    await expect(removeUseUp(sb, W, ['zucchini'])).rejects.toThrow('That didn’t save.');
  });
  it('reads back only the foods not deleted', async () => {
    const { sb, ops } = stub((op) => {
      if (op.verb !== 'delete') return { data: [] };
      return filter(op, 'eq')[1]?.[1] === 'zucchini' ? { data: [{ food: 'zucchini' }] } : { data: [] };
    });
    await removeUseUp(sb, W, ['zucchini', 'brie']);
    const reads = ops.filter((o) => o.verb === 'select');
    expect(reads).toHaveLength(1);
    expect(filter(reads[0], 'eq')).toEqual([['week_id', W], ['food', 'brie']]);
  });
  it('throws a delete error', async () => {
    const { sb } = stub(() => ({ error: { message: 'boom' } }));
    await expect(removeUseUp(sb, W, ['zucchini'])).rejects.toThrow('boom');
  });
  it('throws a read-back error', async () => {
    const { sb } = stub((op) => (op.verb === 'delete' ? { data: [] } : { error: { message: 'read failed' } }));
    await expect(removeUseUp(sb, W, ['zucchini'])).rejects.toThrow('read failed');
  });
  it('sends nothing for no foods', async () => {
    const { sb, ops } = stub();
    await removeUseUp(sb, W, []);
    expect(ops).toHaveLength(0);
  });
});
