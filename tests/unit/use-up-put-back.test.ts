import { describe, expect, it } from 'vitest';
import { OfflineError, putBack } from '@/lib/use-up/put-back';
import { stub } from '../helpers/sb-stub';

const W = 'week-1';
const counter = (log: string[] = []) => {
  const c = { n: 0, log };
  return { c, clearFlag: async () => { c.n++; log.push('clearFlag'); } };
};

describe('putBack', () => {
  it('takes both spellings off, one delete each', async () => {
    const { sb, ops } = stub((op) => (op.verb === 'delete' ? { data: [{ food: 'x' }] } : undefined));
    const { clearFlag } = counter();
    await putBack(sb, { weekId: W, foods: ['spinach', 'baby spinach'], storedFlag: false, offline: false }, clearFlag);
    const deletes = ops.filter((o) => o.verb === 'delete');
    expect(deletes).toHaveLength(2);
    expect(deletes.map((d) => d.table)).toEqual(['week_use_up', 'week_use_up']);
    expect(deletes[0].filters).toContainEqual(['eq', 'food', 'spinach']);
    expect(deletes[1].filters).toContainEqual(['eq', 'food', 'baby spinach']);
  });
  it('with the stored flag on, clears it once, after the delete', async () => {
    const log: string[] = [];
    const { sb } = stub((op) => {
      log.push(op.verb);
      return op.verb === 'delete' ? { data: [{ food: 'zucchini' }] } : undefined;
    });
    const { c, clearFlag } = counter(log);
    await putBack(sb, { weekId: W, foods: ['zucchini'], storedFlag: true, offline: false }, clearFlag);
    expect(c.n).toBe(1);
    expect(log).toEqual(['delete', 'clearFlag']);
  });
  it('with the stored flag off, never clears it', async () => {
    const { sb } = stub((op) => (op.verb === 'delete' ? { data: [{ food: 'zucchini' }] } : undefined));
    const { c, clearFlag } = counter();
    await putBack(sb, { weekId: W, foods: ['zucchini'], storedFlag: false, offline: false }, clearFlag);
    expect(c.n).toBe(0);
  });
  it('nothing left to delete (the other phone took it off) resolves', async () => {
    const { sb } = stub(() => ({ data: [] }));
    const { c, clearFlag } = counter();
    await expect(putBack(sb, { weekId: W, foods: ['zucchini'], storedFlag: true, offline: false }, clearFlag)).resolves.toBeUndefined();
    expect(c.n).toBe(1);
  });
  it('offline throws OfflineError and sends nothing', async () => {
    const { sb, ops } = stub();
    const { c, clearFlag } = counter();
    const p = putBack(sb, { weekId: W, foods: ['zucchini'], storedFlag: true, offline: true }, clearFlag);
    await expect(p).rejects.toBeInstanceOf(OfflineError);
    expect(ops).toHaveLength(0);
    expect(c.n).toBe(0);
  });
  it('a failed delete rethrows and never clears the flag', async () => {
    const { sb } = stub(() => ({ error: { message: 'boom' } }));
    const { c, clearFlag } = counter();
    const p = putBack(sb, { weekId: W, foods: ['zucchini'], storedFlag: true, offline: false }, clearFlag);
    await expect(p).rejects.toThrow('boom');
    await expect(p).rejects.not.toBeInstanceOf(OfflineError);
    expect(c.n).toBe(0);
  });
  it('a delete that left the food there rethrows and never clears the flag', async () => {
    const { sb } = stub((op) => (op.verb === 'delete' ? { data: [] } : { data: [{ food: 'zucchini' }] }));
    const { c, clearFlag } = counter();
    await expect(putBack(sb, { weekId: W, foods: ['zucchini'], storedFlag: true, offline: false }, clearFlag)).rejects.toThrow('That didn’t save.');
    expect(c.n).toBe(0);
  });
  it('a failed flag write reaches the caller', async () => {
    const { sb } = stub((op) => (op.verb === 'delete' ? { data: [{ food: 'zucchini' }] } : undefined));
    const p = putBack(sb, { weekId: W, foods: ['zucchini'], storedFlag: true, offline: false }, async () => {
      throw new Error('refused');
    });
    await expect(p).rejects.toThrow('refused');
  });
});
