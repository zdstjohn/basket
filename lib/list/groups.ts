import type { ListItem } from '@/lib/domain/list';
import type { Role } from '@/lib/domain/types';

export type GroupId = 'meat' | 'veg_protein' | 'produce' | 'dairy' | 'bakery' | 'frozen' | 'pantry' | 'other';

export interface Group {
  id: GroupId;
  title: string;
  roles: Role[];
}

/** The headings, in the order you walk the store. */
export const GROUPS: Group[] = [
  { id: 'meat', title: 'Meat and seafood', roles: ['meat', 'fish'] },
  { id: 'veg_protein', title: 'Beans and tofu', roles: ['veg_protein'] },
  { id: 'produce', title: 'Produce', roles: ['produce'] },
  { id: 'dairy', title: 'Dairy and eggs', roles: ['dairy'] },
  { id: 'bakery', title: 'Bakery', roles: ['bakery'] },
  { id: 'frozen', title: 'Frozen', roles: ['frozen'] },
  { id: 'pantry', title: 'Pantry', roles: ['pantry'] },
  { id: 'other', title: 'Other', roles: ['other'] },
];

export function groupFor(role: Role): Group {
  return GROUPS.find((g) => g.roles.includes(role)) ?? GROUPS[GROUPS.length - 1];
}

/** Items under their headings in shopping order; headings with nothing under them are left out. */
export function groupItems(items: ListItem[]): { id: GroupId; title: string; items: ListItem[] }[] {
  return GROUPS.map((g) => ({
    id: g.id,
    title: g.title,
    items: items.filter((i) => groupFor(i.role).id === g.id),
  })).filter((g) => g.items.length > 0);
}

/** What the staple editor calls each kind of food. */
export const ROLE_LABELS: Record<Role, string> = {
  meat: 'Meat',
  fish: 'Fish',
  veg_protein: 'Beans and tofu',
  produce: 'Produce',
  dairy: 'Dairy',
  bakery: 'Bakery',
  frozen: 'Frozen',
  pantry: 'Pantry',
  other: 'Other',
};

export const ROLES = Object.keys(ROLE_LABELS) as Role[];

/**
 * What is still to buy, under its aisle headings, and what is ticked, in one flat list in shopping order.
 * Pass the items still to buy (not "I have it"); ticked ones leave their aisle for "Got it".
 */
export function splitGotIt(
  items: ListItem[],
  checked: ReadonlySet<string>,
): { toBuy: { id: GroupId; title: string; items: ListItem[] }[]; gotIt: ListItem[] } {
  const inOrder = groupItems(items);
  return {
    toBuy: groupItems(items.filter((i) => !checked.has(i.key))),
    gotIt: inOrder.flatMap((g) => g.items.filter((i) => checked.has(i.key))),
  };
}

/** A heading takes about as much room as this many lines. */
const HEADING = 1.2;

/**
 * The aisles of a laptop's first column; the rest go in the second. Both keep the order you walk the store, and the cut is
 * where the two come out closest in length. Pass every item of the store, ticked or not, so ticking never moves an aisle
 * across.
 */
export function firstColumn(items: ListItem[]): ReadonlySet<GroupId> {
  const groups = groupItems(items);
  const tall = groups.map((g) => g.items.length + HEADING);
  const all = tall.reduce((a, b) => a + b, 0);
  let cut = 0, best = Infinity;
  for (let i = 0, sum = 0; i < groups.length; i++) {
    sum += tall[i];
    if (Math.max(sum, all - sum) < best) [cut, best] = [i + 1, Math.max(sum, all - sum)];
  }
  return new Set(groups.slice(0, cut).map((g) => g.id));
}
