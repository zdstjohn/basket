// Words for the usual breakfasts and lunchboxes. Pure: no React, Next or lib/db imports.
import type { Basic, BasicSlot, DayPlan, Pick, PickKind, PlannedBasic } from '@/lib/domain/basics';
import { matchFood } from '@/lib/domain/families';
import { findFlags, flagCopy, namesLabel, personLabel } from '@/lib/domain/flags';
import { normFood } from '@/lib/domain/list';
import { eatsRole } from '@/lib/domain/portions';
import type { Person } from '@/lib/domain/types';
import type { Day } from '@/lib/domain/weeks';
import { formatMoney } from '@/lib/domain/money-input';
import { dayName, dayShort, formatWeekRange } from '@/lib/week/format';

export const SECTION_TITLE = 'Breakfasts and lunches';
export const SECTION_SUB = 'Set these up once. They go on every week’s list in the right amounts.';
export const BREAKFAST_ROW = 'Weekday breakfasts';
export const boxRow = (label: string): string => `${label}’s lunchbox`;
export const SET_UP = 'Set up';
export const NO_CHILDREN = 'Lunchboxes are for children. Add a child under Who’s eating and their lunchbox shows up here.';
export const LOAD_FAILED = 'We couldn’t load your breakfasts and lunchboxes.';
export const TRY_AGAIN = 'Try again';
export const SAVE_FAILED = 'That didn’t save. Try again.';
export const OFFLINE = 'You’re offline. Connect to change this.';
export const OWN = '+ Your own';
export const LABELS_LINE = 'Packaged foods vary. Check every label.';
export const NO_MAIN = { head: 'Pick at least one main to start.', sub: 'Sides and snacks can wait.' } as const;

/** Where a list line came from: "Breakfasts", "Son’s lunchbox", "Daughter (4)’s lunchbox". */
export function sourceName(basic: Basic, person: Person | null, people: Person[]): string {
  if (basic.slot === 'breakfast') return 'Breakfasts';
  return person ? boxRow(personLabel(person, people)) : 'Lunchbox';
}

/** "A", "A and B", "A, B and C". */
function joinAnd(list: string[]): string {
  if (list.length <= 1) return list.join('');
  return `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
}

const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** First letter lower-cased unless the second is a capital ("PB&J" stays). */
export function lowerFirst(name: string): string {
  if (name.length > 1 && name.charAt(1) !== name.charAt(1).toLowerCase()) return name;
  return name.charAt(0).toLowerCase() + name.slice(1);
}

/** "Mon to Fri", "Tue and Thu", "every day", "no days": days read in the week's own order. */
export function dayRange(days: Day[], weekDays: Day[]): string {
  const inWeek = weekDays.filter((d) => days.includes(d));
  if (inWeek.length === 0) return 'no days';
  if (inWeek.length === weekDays.length) return 'every day';
  const first = weekDays.indexOf(inWeek[0]);
  const run = inWeek.length >= 3 && inWeek.every((d, i) => weekDays.indexOf(d) === first + i);
  return run ? `${dayShort(inWeek[0])} to ${dayShort(inWeek[inWeek.length - 1])}` : joinAnd(inWeek.map(dayShort));
}

const KIND_ORDER: PickKind[] = ['main', 'side', 'snack'];

/** "Turkey sandwich, cheese quesadilla and 5 more · Mon to Fri". */
export function rowSummary(basic: Basic | null, weekDays: Day[]): string {
  if (!basic || basic.picks.length === 0) return 'Not set up yet';
  const ordered = KIND_ORDER.flatMap((k) => basic.picks.filter((p) => p.kind === k));
  const names = ordered.map((p, i) => (i === 0 ? p.name : lowerFirst(p.name)));
  let text: string;
  if (names.length === 1) text = names[0];
  else if (names.length === 2) text = `${names[0]} and ${names[1]}`;
  else text = `${names[0]}, ${names[1]} and ${names.length - 2} more`;
  return `${text} · ${dayRange(basic.days, weekDays)}`;
}

/** "This week: oatmeal Mon and Thu, eggs Tue and Fri, cereal Wed." */
export function breakfastWeekLine(plan: DayPlan[]): string {
  if (plan.length === 0) return 'Pick at least one breakfast to start.';
  const order: Pick[] = [];
  const daysOf = new Map<string, Day[]>();
  for (const { day, picks } of plan) {
    for (const p of picks) {
      if (!daysOf.has(p.key)) { daysOf.set(p.key, []); order.push(p); }
      daysOf.get(p.key)?.push(day);
    }
  }
  const parts = order.map((p) => `${p.short ?? lowerFirst(p.name)} ${joinAnd((daysOf.get(p.key) ?? []).map(dayShort))}`);
  return `This week: ${parts.join(', ')}.`;
}

/** "Mom skips the bacon. Kids get smaller helpings." */
export function breakfastNotes(basic: Basic, people: Person[]): string {
  const out: string[] = [];
  skip: for (const pick of basic.picks) {
    for (const food of pick.foods) {
      if (food.role !== 'meat' && food.role !== 'fish') continue;
      const who = people.filter((p) => !eatsRole(p.diet, food.role));
      if (who.length === 0) continue;
      out.push(`${namesLabel(who, people)} ${who.length === 1 ? 'skips' : 'skip'} the ${food.canonical}.`);
      break skip;
    }
  }
  if (people.some((p) => p.age < 14)) out.push('Kids get smaller helpings.');
  return out.join(' ');
}

/** The week card for a lunchbox: how many, and which school days are off. `usual` is the child’s own school-day count. */
export function boxWeekLines(n: number, usual: number, daysOff: Day[], weekDays: Day[]): { head: string; sub: string | null } {
  void usual;
  const head = `This week: ${n} lunchbox${n === 1 ? '' : 'es'}.`;
  const off = weekDays.filter((d) => daysOff.includes(d));
  return { head, sub: off.length > 0 ? `No school ${joinAnd(off.map(dayName))}.` : null };
}

/** What to check people's allergies against: the pick's name and each food. */
export function pickNames(pick: Pick): string[] {
  return [pick.name, ...pick.foods.map((f) => f.canonical)];
}

export interface PickLine { kind: 'allergy' | 'dislike'; head: string | null; body: string }

function lineFor(pick: Pick, kind: PickLine['kind'], head: string | null, cardBody: string): PickLine {
  if (kind === 'dislike') return { kind, head, body: cardBody };
  if (cardBody.startsWith('Lists ')) return { kind, head, body: `${pick.name} lists ${cardBody.slice('Lists '.length)}` };
  if (cardBody.toLowerCase().startsWith(pick.name.toLowerCase())) return { kind, head, body: cardBody };
  return { kind, head, body: `${pick.name}: ${cardBody}` };
}

/** One line per allergy, each naming the pick; with no allergy, the first won't-eat. Never "This recipe". */
export function pickAllergyLines(pick: Pick, who: Person[], people: Person[]): PickLine[] {
  const flags = findFlags(pickNames(pick), who);
  const allergies = flags.filter((f) => f.kind === 'allergy');
  if (allergies.length > 0) {
    return allergies.map((f) => {
      const c = flagCopy(f, people);
      return lineFor(pick, 'allergy', c.cardHead, c.cardBody);
    });
  }
  const dislike = flags.find((f) => f.kind === 'dislike');
  if (!dislike) return [];
  const c = flagCopy(dislike, people);
  return [lineFor(pick, 'dislike', null, c.cardBody)];
}

/** The allergy lines of every pick, once each. */
export function basicAllergyLines(basic: Basic, who: Person[], people: Person[]): PickLine[] {
  const seen = new Set<string>();
  const out: PickLine[] = [];
  for (const pick of basic.picks) {
    if (seen.has(pick.key)) continue;
    seen.add(pick.key);
    out.push(...pickAllergyLines(pick, who, people).filter((l) => l.kind === 'allergy'));
  }
  return out;
}

/** A lunchbox is for its child; breakfasts are for everyone. */
export function whoFor(basic: { slot: BasicSlot }, person: Person | null, people: Person[]): Person[] {
  if (basic.slot === 'lunch') return person ? [person] : [];
  return people;
}

export function showsLabelsLine(who: Person[]): boolean {
  return who.some((p) => (p.allergies ?? []).length > 0);
}

/** A note when a picked food is also an active staple (staples are bought on top). */
export function stapleNote(picks: Pick[], staples: { canonical: string; active: boolean }[]): string | null {
  const foods = picks.flatMap((p) => p.foods.map((f) => normFood(f.canonical)));
  const hit: string[] = [];
  for (const s of staples) {
    if (!s.active) continue;
    const name = s.canonical.trim();
    if (name === '' || hit.includes(name)) continue;
    if (foods.some((f) => matchFood(s.canonical, f) !== null || matchFood(f, s.canonical) !== null)) hit.push(name);
  }
  if (hit.length === 0) return null;
  const tail = 'Staples are bought on top of this, so you may want to turn';
  return hit.length === 1
    ? `${capital(hit[0])} is also in your staples. ${tail} that one off.`
    : `${capital(joinAnd(hit))} are also in your staples. ${tail} those off.`;
}

export function editorIntro(slot: BasicSlot, person: Person | null, people: Person[]): { title: string; sub: string } {
  if (slot === 'breakfast') {
    return { title: BREAKFAST_ROW, sub: 'Pick your usual ones. Basket takes turns through them and buys enough for everyone.' };
  }
  return {
    title: person ? boxRow(personLabel(person, people)) : 'Lunchbox',
    sub: 'One main, two sides and a snack each school day. Basket takes turns through what you pick.',
  };
}

/** Every lunchbox this week, across children. */
export function lunchboxCount(planned: PlannedBasic[]): number {
  return planned.filter((p) => p.basic.slot === 'lunch').reduce((n, p) => n + p.plan.length, 0);
}

const ORDER: Day[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const hasMain = (b: Basic): boolean => b.picks.some((p) => p.kind === 'main');
/** A lunchbox is set up once it has a main: without one nothing is packed. */
const lunches = (planned: PlannedBasic[]): PlannedBasic[] => planned.filter((p) => p.basic.slot === 'lunch' && hasMain(p.basic));

export const SCHOOL_TITLE = 'School days this week';
export const schoolSub = (weekStart: string): string =>
  `${formatWeekRange(weekStart)}. Mark the days with no school. Lunchboxes skip them.`;

const boxes = (n: number): string => `${n} lunchbox${n === 1 ? '' : 'es'}`;

/** The three lines of the week card: breakfasts, how many lunchboxes, and who gets them. */
export function cardCopy(
  planned: PlannedBasic[],
  people: Person[],
  weekDays: Day[],
): { breakfast: string | null; boxHead: string | null; boxSub: string | null } {
  const bf = planned.find((p) => p.basic.slot === 'breakfast' && hasMain(p.basic));
  const breakfast = bf ? `${dayRange(bf.days, weekDays)} · ${bf.basic.picks.map((p) => lowerFirst(p.name)).join(', ')}` : null;
  const lunch = lunches(planned);
  if (lunch.length === 0) return { breakfast, boxHead: null, boxSub: null };
  const n = lunchboxCount(lunch);
  if (n === 0) {
    return { breakfast, boxHead: 'No lunchboxes this week', boxSub: lunch.some((p) => p.basic.days.length > 0) ? 'No school all week' : null };
  }
  const sub = lunch
    .filter((p) => p.person && p.plan.length > 0)
    .map((p) => `${personLabel(p.person as Person, people)} ${p.plan.length}`)
    .join(' · ');
  return { breakfast, boxHead: boxes(n), boxSub: sub === '' ? null : sub };
}

/** Every day any lunchbox has, in sun to sat order. */
export function schoolDaysOf(planned: PlannedBasic[]): Day[] {
  const set = new Set(lunches(planned).flatMap((p) => p.basic.days));
  return ORDER.filter((d) => set.has(d));
}

/** "School Mon to Fri", or with days off, "No school Thu and Fri". */
export function schoolLine(schoolDays: Day[], daysOff: Day[], weekDays: Day[]): string {
  const off = schoolDays.filter((d) => daysOff.includes(d));
  return off.length === 0 ? `School ${dayRange(schoolDays, weekDays)}` : `No school ${dayRange(off, weekDays)}`;
}

export function schoolSummary(now: number, usual: number): string {
  if (now === usual) return `${boxes(now)} this week.`;
  return `${boxes(now)} this week, down from ${usual}. Next week is back to normal.`;
}

/** Why the budget moved. Always "about": many of these rows are estimates. */
export function addsLine(cents: number): string | null {
  return cents > 0 ? `Breakfasts and lunchboxes add about ${formatMoney(cents)} to this week’s list.` : null;
}
