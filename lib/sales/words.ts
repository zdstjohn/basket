import type { Sale } from '@/lib/domain/sales';
import type { Day } from '@/lib/domain/weeks';
import { krogerStore, type KrogerChain } from '@/lib/kroger/banner';
import { DAY_IDS, dayName } from '@/lib/week/format';

// Every sentence of Store sales (family phase d). Pure: no database, no React. Money is whole cents, always
// "about", never a percentage; the one percentage is the rule line's own "at least 10%".

export const SALES_COPY = {
  title: 'On sale this week',
  see: 'See',
  seeLabel: 'See what’s on sale',
  dinners: 'Dinners from the sales',
  foods: 'What’s on sale',
  noDinners: 'None of your saved dinners use these. Tap a food to search with it.',
  rule: 'Only real sales: at least 10% under what it usually costs at your store. Tags that are there every week don’t count.',
  thin: 'We haven’t seen this price at your store before, so it’s compared with the store’s regular price.',
  noStoreTitle: 'Pick your store first.',
  noStoreBody: 'Sales are for one store. Choose yours in Household.',
  openHousehold: 'Open Household',
  noneYetTitle: 'No prices for your store yet.',
  noneYetBody: 'We check every Wednesday morning. Come back after the next one.',
  nothingTitle: 'Nothing is really on sale this week.',
  nothingBody: 'Tags that are there every week don’t count.',
  loadFailed: 'We couldn’t load the sales. Try again.',
  tryAgain: 'Try again',
  thisWeek: 'This week',
  lastChecked: 'Last checked',
  usually: 'Usually',
  yourDinners: 'Your dinners that use it',
  byPound: 'sold by the pound',
} as const;

/** 199 → "$1.99", 300 → "$3.00". */
export function priceText(cents: number): string {
  const c = Math.round(cents);
  return `$${Math.floor(c / 100)}.${String(c % 100).padStart(2, '0')}`;
}

export function priceWords(sale: Sale): { now: string; usual: string; per: 'a lb' | 'each' | null } {
  const { soldBy, size } = sale.row;
  const per = soldBy === 'WEIGHT' ? 'a lb' : size?.kind === 'count' && size.amount === 1 ? 'each' : null;
  return { now: priceText(sale.saleCents), usual: priceText(sale.usualCents), per };
}

const weeksWord = (n: number): string => `${n} ${n === 1 ? 'week' : 'weeks'}`;
const REGULAR = 'so for now it’s compared with today’s regular price.';

/** How we know the usual price. */
export function knowWords(sale: Sale): string {
  if (sale.weeks === 1) return 'Usual price is what it cost the last time we saw it at your store.';
  if (sale.weeks >= 2) return `Usual price is the middle of what it cost over the last ${weeksWord(sale.weeks)} at your store.`;
  return `This is the first week we’ve watched this, ${REGULAR}`;
}

/** "Saves about $4" / "Saves about 75¢"; null under 50¢. */
export function aboutWords(cents: number): string | null {
  if (cents >= 100) return `Saves about $${Math.round(cents / 100)}`;
  const r = Math.round(cents / 5) * 5;
  if (r >= 100) return 'Saves about $1';
  if (cents >= 50) return `Saves about ${r}¢`;
  return null;
}

/** A dinner's sale line: the saving when it is big enough to name, else just "On sale:". */
export function savesWords(s: { cents: number; foods: string[] }): { strong: string; rest: string; joiner: ' · ' | ' ' } | null {
  if (s.foods.length === 0) return null;
  const rest = s.foods.join(', ');
  const about = aboutWords(s.cents);
  return about ? { strong: about, rest, joiner: ' · ' } : { strong: 'On sale:', rest, joiner: ' ' };
}

/** Pounds with one decimal, dropping ".0". */
const pounds = (n: number): string => String(Math.round(n * 10) / 10);

/** The sheet's line for one food in one dinner. */
export function familyWords(p: { cents: number; amount: number; weight: boolean }): { strong: string | null; rest: string } {
  const rest = p.weight ? `${pounds(p.amount)} lb for your family` : `${p.amount} to buy for your family`;
  return { strong: aboutWords(p.cents), rest };
}

/** The week's line: the first two foods, then a count. */
export function salesLine(sales: Sale[], storeName: string): string | null {
  if (sales.length === 0) return null;
  const foods = sales.map((s) => s.food);
  const named = foods.slice(0, 2).join(', ');
  const more = foods.length > 2 ? ` and ${foods.length - 2} more` : '';
  return `On sale at ${storeName}: ${named}${more}`;
}

export const foodsCount = (n: number): string => `${n} ${n === 1 ? 'food' : 'foods'}`;
export const showAll = (n: number): string => `Show all ${n}`;

const utc = (ymd: string): Date => new Date(`${ymd}T00:00:00Z`);
const monthDay = (ymd: string): string =>
  new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(utc(ymd));

/** The weekday name within the last week (0–6 days before today), else "Nov 18". */
function when(checkedOn: string, today: string): string {
  const days = Math.round((utc(today).getTime() - utc(checkedOn).getTime()) / 86_400_000);
  return days >= 0 && days <= 6 ? dayName(DAY_IDS[utc(checkedOn).getUTCDay()]) : monthDay(checkedOn);
}

/** "QFC · Tacoma Proctor · prices checked Wednesday": the household's store, its place, when. */
export function storeLine(locationName: string | null, checkedOn: string, today: string, cartChains: readonly KrogerChain[]): string {
  const { name, place } = krogerStore(locationName, cartChains);
  return [name, place, `prices checked ${when(checkedOn, today)}`].filter(Boolean).join(' · ');
}

export const staleLine = (checkedOn: string): string => `Prices were last checked ${monthDay(checkedOn)}. They may have changed.`;

export const offlineLine = (checkedOn: string, today: string): string =>
  `You’re offline. These are the prices from ${when(checkedOn, today)}.`;

export const searchLabel = (food: string): string => `Search recipes with ${food}`;

export const searchNoteFor = (day: Day): string => `Opens ${dayName(day)}’s search with it typed in.`;

/** A search card's line: the first three sale foods. */
export function onSaleLine(foods: string[]): { strong: string; rest: string } | null {
  if (foods.length === 0) return null;
  return { strong: 'On sale:', rest: `${foods.slice(0, 3).join(', ')}${foods.length > 3 ? '…' : ''}` };
}

export const capital = (food: string): string => food.charAt(0).toUpperCase() + food.slice(1);
