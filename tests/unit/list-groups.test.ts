import { describe, expect, it } from "vitest";
import { GROUPS, groupFor, groupItems, firstColumn, splitGotIt } from "@/lib/list/groups";
import type { ListItem } from "@/lib/domain/list";

const item = (canonical: string, role: ListItem['role']): ListItem => ({
  key: canonical, canonical, qty: { amount: 1, kind: 'count', base: 'each' }, parts: [{ amount: 1, kind: 'count', base: 'each' }], role,
  store: 'fred_meyer', estimateCents: 100, haveIt: false, alwaysHave: false, outsideBudget: false, sources: [],
});

describe('groups', () => {
  it('names the headings in shopping order', () => {
    expect(GROUPS.map((g) => g.title)).toEqual([
      'Meat and seafood', 'Beans and tofu', 'Produce', 'Dairy and eggs', 'Bakery', 'Frozen', 'Pantry', 'Other',
    ]);
  });
  it('puts meat and fish together', () => {
    expect(groupFor('meat').title).toBe('Meat and seafood');
    expect(groupFor('fish').title).toBe('Meat and seafood');
    expect(groupFor('veg_protein').title).toBe('Beans and tofu');
    expect(groupFor('dairy').title).toBe('Dairy and eggs');
  });
  it('groups items under their headings, in order, and skips empty groups', () => {
    const out = groupItems([item('salmon', 'fish'), item('onion', 'produce'), item('chicken', 'meat'), item('beans', 'veg_protein')]);
    expect(out.map((g) => g.title)).toEqual(['Meat and seafood', 'Beans and tofu', 'Produce']);
    expect(out[0].items.map((i) => i.canonical)).toEqual(['salmon', 'chicken']);
  });
  it('shows every item with no truncation', () => {
    const many = Array.from({ length: 40 }, (_, i) => item(`veg ${i}`, 'produce'));
    expect(groupItems(many)[0].items).toHaveLength(40);
  });
});

describe('splitGotIt', () => {
  it('moves ticked items out of their aisles into one Got it list, in shopping order', () => {
    const items = [item('salmon', 'fish'), item('onion', 'produce'), item('chicken', 'meat'), item('beans', 'veg_protein')];
    const out = splitGotIt(items, new Set(['onion', 'salmon']));
    expect(out.toBuy.map((g) => g.title)).toEqual(['Meat and seafood', 'Beans and tofu']);
    expect(out.toBuy[0].items.map((i) => i.canonical)).toEqual(['chicken']);
    expect(out.gotIt.map((i) => i.canonical)).toEqual(['salmon', 'onion']);
  });
  it('leaves nothing in Got it when nothing is ticked, and nothing to buy when all are', () => {
    const items = [item('onion', 'produce')];
    expect(splitGotIt(items, new Set()).gotIt).toEqual([]);
    const all = splitGotIt(items, new Set(['onion']));
    expect(all.toBuy).toEqual([]);
    expect(all.gotIt).toHaveLength(1);
  });
});

describe('firstColumn', () => {
  const many = (n: number, role: ListItem['role']) => Array.from({ length: n }, (_, i) => item(`${role} ${i}`, role));
  it('cuts the aisles in walking order where the two columns come out closest', () => {
    expect([...firstColumn([...many(2, 'meat'), ...many(5, 'veg_protein'), ...many(7, 'produce'), ...many(1, 'bakery')])]).toEqual(['meat', 'veg_protein']);
    expect([...firstColumn([...many(9, 'meat'), ...many(1, 'produce'), ...many(1, 'dairy')])]).toEqual(['meat']);
    expect([...firstColumn(many(3, 'produce'))]).toEqual(['produce']);
    expect([...firstColumn([])]).toEqual([]);
  });
});
