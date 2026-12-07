import { describe, expect, it } from 'vitest';
import { weekBasics } from '@/lib/domain/basics';
import { familyOfFive } from '@/lib/fixtures/household';
import { BREAKFASTS, LUNCH_MAINS, LUNCH_SIDES, LUNCH_SNACKS } from '@/lib/domain/basic-picks';
import { COMMON_ALLERGENS } from '@/lib/domain/families';
import type { Basic, DayPlan, Pick, PlannedBasic } from '@/lib/domain/basics';
import type { Person } from '@/lib/domain/types';
import type { Day } from '@/lib/domain/weeks';
import {
  LABELS_LINE, NO_MAIN, SCHOOL_TITLE, addsLine, basicAllergyLines, boxWeekLines, breakfastNotes, breakfastWeekLine, dayRange, editorIntro,
  cardCopy, lowerFirst, lunchboxCount, pickAllergyLines, pickNames, rowSummary, schoolDaysOf, schoolLine, schoolSub, schoolSummary,
  showsLabelsLine, stapleNote, whoFor,
} from '@/lib/week/basics-copy';

const school: Day[] = ['mon', 'tue', 'wed', 'thu', 'fri'];
const sunWeek: Day[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const wedWeek: Day[] = ['wed', 'thu', 'fri', 'sat', 'sun', 'mon', 'tue'];
const by = (list: readonly Pick[], name: string): Pick => {
  const p = list.find((x) => x.name === name);
  if (!p) throw new Error(name);
  return p;
};
const trail = by(LUNCH_SNACKS, 'Trail mix');
const pbj = by(LUNCH_MAINS, 'PB&J');
const box = (picks: Pick[]): Basic => ({ id: 'b', slot: 'lunch', personId: 'son', days: school, picks });
const mk = (id: string, name: string, age: number, extra: Partial<Person> = {}): Person =>
  ({ id, name, age, diet: 'none', appetite: 1, dislikes: [], ...extra });
const kids = [mk('son', 'Son', 8), mk('daughter-4', 'Daughter', 4, { allergies: ['tree nuts'] }), mk('daughter-6', 'Daughter', 6)];

describe('lowerFirst', () => {
  it('lowers the first letter unless the second is a capital', () => {
    expect(lowerFirst('Turkey sandwich')).toBe('turkey sandwich');
    expect(lowerFirst('PB&J')).toBe('PB&J');
    expect(lowerFirst('A')).toBe('a');
  });
});

describe('dayRange', () => {
  it.each([
    [school, sunWeek, 'Mon to Fri'],
    [['tue', 'thu'], sunWeek, 'Tue and Thu'],
    [['mon', 'wed', 'fri'], sunWeek, 'Mon, Wed and Fri'],
    [sunWeek, sunWeek, 'every day'],
    [[], sunWeek, 'no days'],
    [school, wedWeek, 'Wed, Thu, Fri, Mon and Tue'],
  ] as [Day[], Day[], string][])('%j in %j reads "%s"', (days, week, text) => expect(dayRange(days, week)).toBe(text));
});

describe('rowSummary', () => {
  const picks = (names: string[]): Pick[] => names.map((n, i) => ({ key: `k${i}`, name: n, kind: 'main', foods: [] }));
  const b = (p: Pick[]): Basic => ({ ...box(p) });
  it('says not set up for null and for no picks', () => {
    expect(rowSummary(null, sunWeek)).toBe('Not set up yet');
    expect(rowSummary(b([]), sunWeek)).toBe('Not set up yet');
  });
  it('one, two and many picks', () => {
    expect(rowSummary(b(picks(['Oatmeal'])), sunWeek)).toBe('Oatmeal · Mon to Fri');
    expect(rowSummary(b(picks(['Turkey sandwich', 'Cheese quesadilla'])), sunWeek)).toBe('Turkey sandwich and cheese quesadilla · Mon to Fri');
    expect(rowSummary(b(picks(['Turkey sandwich', 'Cheese quesadilla', 'a', 'b', 'c', 'd', 'e'])), sunWeek))
      .toBe('Turkey sandwich, cheese quesadilla and 5 more · Mon to Fri');
  });
  it('orders mains, sides, snacks and keeps PB&J as written', () => {
    const list: Pick[] = [
      { key: 'a', name: 'Apple', kind: 'side', foods: [] },
      { key: 'b', name: 'Hummus and pita', kind: 'main', foods: [] },
      { key: 'c', name: 'PB&J', kind: 'main', foods: [] },
      ...['x', 'y', 'z', 'w'].map((n): Pick => ({ key: n, name: n, kind: 'snack', foods: [] })),
    ];
    expect(rowSummary(b(list), sunWeek)).toBe('Hummus and pita, PB&J and 5 more · Mon to Fri');
    const six = list.slice(0, 6);
    expect(rowSummary(b(six), sunWeek)).toBe('Hummus and pita, PB&J and 4 more · Mon to Fri');
  });
});

describe('breakfastWeekLine and breakfastNotes', () => {
  const [oat, eggs, cereal] = ['b:oatmeal', 'b:eggs', 'b:cereal'].map((k) => BREAKFASTS.find((p) => p.key === k) as Pick);
  const plan: DayPlan[] = [oat, eggs, cereal, oat, eggs].map((p, i) => ({ day: school[i], picks: [p] }));
  it('lists each pick with its days', () => {
    expect(breakfastWeekLine(plan)).toBe('This week: oatmeal Mon and Thu, eggs Tue and Fri, cereal Wed.');
    expect(breakfastWeekLine([])).toBe('Pick at least one breakfast to start.');
  });
  it('notes who skips meat and that kids get less', () => {
    const basic: Basic = { id: 'b', slot: 'breakfast', personId: null, days: school, picks: [oat, eggs] };
    expect(breakfastNotes(basic, familyOfFive)).toBe('Mom skips the bacon. Kids get smaller helpings.');
    const adults = [mk('a', 'Ann', 40), mk('b', 'Bo', 41)];
    expect(breakfastNotes({ ...basic, picks: [oat] }, adults)).toBe('');
    expect(breakfastNotes({ ...basic, picks: [eggs] }, [mk('a', 'Ann', 40, { diet: 'vegan' }), mk('b', 'Bo', 41, { diet: 'vegetarian' })]))
      .toBe('Ann and Bo skip the bacon.');
  });
});

describe('boxWeekLines', () => {
  it('counts lunchboxes and names the days off', () => {
    expect(boxWeekLines(3, 5, ['thu', 'fri'], school)).toEqual({ head: 'This week: 3 lunchboxes.', sub: 'No school Thursday and Friday.' });
    expect(boxWeekLines(1, 1, [], school)).toEqual({ head: 'This week: 1 lunchbox.', sub: null });
    expect(boxWeekLines(0, 5, [], school).head).toBe('This week: 0 lunchboxes.');
    expect(boxWeekLines(2, 5, ['fri', 'mon', 'thu'], wedWeek).sub).toBe('No school Thursday, Friday and Monday.');
    expect(NO_MAIN).toEqual({ head: 'Pick at least one main to start.', sub: 'Sides and snacks can wait.' });
  });
});

describe('allergy lines', () => {
  it('names the pick for an often-has allergy, with no recipe wording', () => {
    expect(pickAllergyLines(trail, [kids[1]], kids)).toEqual([
      { kind: 'allergy', head: 'Tree nut allergy: Daughter (4)', body: 'Trail mix often has tree nuts. Check labels.' },
    ]);
  });
  it('makes one line per allergy', () => {
    const two = mk('d', 'Dee', 5, { allergies: ['peanuts', 'tree nuts'] });
    const lines = pickAllergyLines(trail, [two], [two]);
    expect(lines).toHaveLength(2);
    expect(lines.every((l) => l.kind === 'allergy' && !/recipe/i.test(l.body))).toBe(true);
  });
  it('is empty for someone with nothing to flag', () => {
    expect(pickAllergyLines(trail, [kids[0]], kids)).toEqual([]);
  });
  it('gives a won’t-eat line when there is no allergy', () => {
    const son = mk('son', 'Son', 8, { dislikes: ['yogurt'] });
    expect(pickAllergyLines(by(LUNCH_SIDES, 'Yogurt'), [son], [son]))
      .toEqual([{ kind: 'dislike', head: null, body: 'Has yogurt. Son won’t eat it.' }]);
  });
  it('starts a "Lists" line with the pick name', () => {
    const p = mk('p', 'Pat', 6, { allergies: ['peanuts'] });
    const lines = pickAllergyLines(pbj, [p], [p]);
    expect(lines).toHaveLength(1);
    expect(lines[0].body.startsWith('PB&J lists ')).toBe(true);
    expect(lines[0].body.endsWith('Check labels.')).toBe(true);
  });
  it('prefixes the pick name when the body names something else', () => {
    const p = mk('p', 'Pat', 6, { allergies: ['milk'] });
    const cereal = by(BREAKFASTS, 'Cereal and milk');
    const lines = pickAllergyLines(cereal, [p], [p]);
    expect(lines[0].body.startsWith('Cereal and milk')).toBe(true);
  });
  it('lists pick names: the name and each food', () => {
    expect(pickNames(pbj)).toEqual(['PB&J', 'sandwich bread', 'peanut butter', 'strawberry jam']);
  });
  it('gives each pick’s lines once for a lunchbox', () => {
    const kid = mk('son', 'Son', 8, { allergies: ['milk', 'wheat'] });
    const b = box([by(LUNCH_MAINS, 'Turkey sandwich'), by(LUNCH_MAINS, 'Cheese quesadilla')]);
    const lines = basicAllergyLines(b, [kid], [kid]);
    expect(lines).toHaveLength(4);
    expect(lines.every((l) => l.kind === 'allergy' && !/recipe/i.test(l.body))).toBe(true);
    expect(lines.filter((l) => l.body.startsWith('Turkey sandwich'))).toHaveLength(2);
    expect(lines.filter((l) => l.body.startsWith('Cheese quesadilla'))).toHaveLength(2);
    expect(basicAllergyLines({ ...b, picks: [b.picks[0], b.picks[0]] }, [kid], [kid])).toHaveLength(2);
  });
});

describe('who, labels and staples', () => {
  it('whoFor: a lunchbox is for its child, breakfasts for everyone', () => {
    expect(whoFor({ slot: 'lunch' }, familyOfFive[2], familyOfFive)).toEqual([familyOfFive[2]]);
    expect(whoFor({ slot: 'breakfast' }, null, familyOfFive)).toEqual(familyOfFive);
  });
  it('showsLabelsLine is true when anyone has an allergy', () => {
    expect(showsLabelsLine(kids)).toBe(true);
    expect(showsLabelsLine([kids[0]])).toBe(false);
    expect(LABELS_LINE).toBe('Packaged foods vary. Check every label.');
  });
  const cereal = by(BREAKFASTS, 'Cereal and milk');
  const eggs = by(BREAKFASTS, 'Eggs, toast and bacon');
  it('stapleNote names staples that overlap', () => {
    expect(stapleNote([cereal], [{ canonical: 'whole milk', active: true }]))
      .toBe('Whole milk is also in your staples. Staples are bought on top of this, so you may want to turn that one off.');
    expect(stapleNote([cereal, eggs], [{ canonical: 'whole milk', active: true }, { canonical: 'large eggs', active: true }, { canonical: 'rice', active: true }]))
      .toBe('Whole milk and large eggs are also in your staples. Staples are bought on top of this, so you may want to turn those off.');
    expect(stapleNote([cereal], [{ canonical: 'whole milk', active: false }])).toBeNull();
  });
});

describe('editorIntro and lunchboxCount', () => {
  it('writes the intros', () => {
    expect(editorIntro('breakfast', null, familyOfFive)).toEqual({
      title: 'Weekday breakfasts',
      sub: 'Pick your usual ones. Basket takes turns through them and buys enough for everyone.',
    });
    const sub = 'One main, two sides and a snack each school day. Basket takes turns through what you pick.';
    expect(editorIntro('lunch', familyOfFive[2], familyOfFive)).toEqual({ title: 'Son’s lunchbox', sub });
    expect(editorIntro('lunch', familyOfFive[4], familyOfFive).title).toBe('Daughter (4)’s lunchbox');
  });
  it('counts lunchboxes across children', () => {
    const planned = (slot: 'lunch' | 'breakfast', n: number): PlannedBasic => ({
      basic: { ...box([]), slot }, person: null, days: school.slice(0, n), plan: school.slice(0, n).map((day) => ({ day, picks: [] })),
    });
    expect(lunchboxCount([planned('lunch', 3), planned('lunch', 5), planned('breakfast', 5)])).toBe(8);
  });
});

describe('wording sweep', () => {
  it('never sounds like a guarantee', () => {
    const everything: Person = mk('a', 'Allie', 5, { allergies: [...COMMON_ALLERGENS], dislikes: ['yogurt'] });
    const picks = [...BREAKFASTS, ...LUNCH_MAINS, ...LUNCH_SIDES, ...LUNCH_SNACKS];
    const strings: string[] = [LABELS_LINE];
    for (const p of picks) {
      for (const l of pickAllergyLines(p, [everything], [everything])) strings.push(l.body, l.head ?? '');
      const b: Basic = { id: 'x', slot: 'lunch', personId: 'a', days: school, picks: [p] };
      strings.push(rowSummary(b, sunWeek), breakfastNotes({ ...b, slot: 'breakfast' }, [everything]), stapleNote([p], [{ canonical: 'milk', active: true }]) ?? '');
    }
    strings.push(editorIntro('lunch', everything, [everything]).sub, editorIntro('breakfast', null, [everything]).sub);
    for (const s of strings) expect(s).not.toMatch(/\b(safe|nut-free|allergen-free|no allergens|free of|recipe)\b/i);
    expect(strings.some((s) => s.length > 20)).toBe(true);
  });
});

describe('the week card', () => {
  const week: Day[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  const sourceFor = (): string => 's';
  const eggs = by(BREAKFASTS, 'Eggs, toast and bacon');
  const breakfast: Basic = {
    id: 'bf', slot: 'breakfast', personId: null, days: school,
    picks: [by(BREAKFASTS, 'Oatmeal with berries'), eggs, by(BREAKFASTS, 'Cereal and milk')],
  };
  const lunch = (id: string, days: Day[]): Basic => ({ id: `l-${id}`, slot: 'lunch', personId: id, days, picks: [pbj] });
  const planned = (basics: Basic[], daysOff: Day[]): PlannedBasic[] =>
    weekBasics(basics, kids, week, { daysOff, breakfastPlanned: [], weekStart: '2026-11-23' }, sourceFor).planned;
  const all = [breakfast, lunch('son', school), lunch('daughter-6', school), lunch('daughter-4', ['tue', 'thu'])];

  it('reads the artboard week', () => {
    expect(cardCopy(planned(all, ['thu', 'fri']), kids, week)).toEqual({
      breakfast: 'Mon to Fri · oatmeal with berries, eggs, toast and bacon, cereal and milk',
      boxHead: '7 lunchboxes',
      boxSub: 'Son 3 · Daughter (6) 3 · Daughter (4) 1',
    });
  });
  it('is empty with nothing set up, and for a breakfast or box with no main', () => {
    expect(cardCopy([], kids, week)).toEqual({ breakfast: null, boxHead: null, boxSub: null });
    expect(cardCopy(planned([{ ...breakfast, picks: [] }, { ...lunch('son', school), picks: [] }], []), kids, week))
      .toEqual({ breakfast: null, boxHead: null, boxSub: null });
  });
  it('says so when every school day is off', () => {
    expect(cardCopy(planned(all, school), kids, week)).toMatchObject({ boxHead: 'No lunchboxes this week', boxSub: 'No school all week' });
  });
  it('says one lunchbox in the singular', () => {
    expect(cardCopy(planned([lunch('son', ['mon'])], []), kids, week)).toMatchObject({ boxHead: '1 lunchbox', boxSub: 'Son 1' });
  });
  it('lists the school days in sun to sat order', () => {
    expect(schoolDaysOf(planned(all, []))).toEqual(['mon', 'tue', 'wed', 'thu', 'fri']);
    expect(schoolDaysOf(planned([breakfast], []))).toEqual([]);
    expect(schoolDaysOf(planned([lunch('son', ['sat', 'mon', 'sun'])], []))).toEqual(['sun', 'mon', 'sat']);
  });
  it('reads the school line three ways', () => {
    expect(schoolLine(school, [], week)).toBe('School Mon to Fri');
    expect(schoolLine(school, ['thu', 'fri'], week)).toBe('No school Thu and Fri');
    expect(schoolLine(school, school, week)).toBe('No school Mon to Fri');
    expect(schoolLine(school, ['sat'], week)).toBe('School Mon to Fri');
  });
  it('reads the sheet summary', () => {
    expect(schoolSummary(5, 5)).toBe('5 lunchboxes this week.');
    expect(schoolSummary(1, 1)).toBe('1 lunchbox this week.');
    expect(schoolSummary(7, 12)).toBe('7 lunchboxes this week, down from 12. Next week is back to normal.');
    expect(SCHOOL_TITLE).toBe('School days this week');
    expect(schoolSub('2026-11-22')).toBe('Nov 22 – 28. Mark the days with no school. Lunchboxes skip them.');
  });
  it('words what it adds, always "about"', () => {
    expect(addsLine(6412)).toBe('Breakfasts and lunchboxes add about $64.12 to this week’s list.');
    expect(addsLine(0)).toBeNull();
  });
});
