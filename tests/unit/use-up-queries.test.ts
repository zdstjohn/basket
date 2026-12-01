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
  it('deletes on week_id and the foods, and asks for them back', async () => {
    const { sb, ops } = stub((op) => (op.verb === 'delete' ? { data: [{ food: 'zucchini' }, { food: 'baby zucchini' }] } : undefined));
    await removeUseUp(sb, W, ['zucchini', 'baby zucchini']);
    expect(ops).toHaveLength(1);
    expect(ops[0].table).toBe('week_use_up');
    expect(ops[0].verb).toBe('delete');
    expect(filter(ops[0], 'eq')).toEqual([['week_id', W]]);
    expect(filter(ops[0], 'in')).toEqual([['food', ['zucchini', 'baby zucchini']]]);
    expect(filter(ops[0], 'select')).toEqual([['food']]);
  });
  it('nothing deleted and the food already gone (the other phone took it off) is fine', async () => {
    const { sb, ops } = stub((op) => (op.verb === 'delete' ? { data: [] } : { data: [] }));
    await expect(removeUseUp(sb, W, ['zucchini'])).resolves.toBeUndefined();
    expect(ops.map((o) => o.verb)).toEqual(['delete', 'select']);
    expect(filter(ops[1], 'eq')).toEqual([['week_id', W]]);
    expect(filter(ops[1], 'in')).toEqual([['food', ['zucchini']]]);
  });
  it('nothing deleted and the food still there did not save', async () => {
    const { sb } = stub((op) => (op.verb === 'delete' ? { data: [] } : { data: [{ food: 'zucchini' }] }));
    await expect(removeUseUp(sb, W, ['zucchini'])).rejects.toThrow('That didn’t save.');
  });
  it('reads back only the foods not deleted', async () => {
    const { sb, ops } = stub((op) => (op.verb === 'delete' ? { data: [{ food: 'zucchini' }] } : { data: [] }));
    await removeUseUp(sb, W, ['zucchini', 'brie']);
    expect(filter(ops[1], 'in')).toEqual([['food', ['brie']]]);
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
