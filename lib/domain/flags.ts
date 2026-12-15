import { allergyParts, familiesFor, matchFood, unknownParts, type Family } from './families';
import type { Meal, Person, PersonChange } from './types';
import { singular } from './words';

export interface Flag {
  kind: 'allergy' | 'dislike';
  food: string; // as the person listed it: 'tree nuts', 'mushrooms'
  found: string[]; // distinct matched ingredient words, in recipe order: ['almonds']
  often: boolean; // true only when every hit was an "often has"
  people: Person[]; // everyone who listed this food, in household order
  foods?: string[]; // after a merge: every typed food in it, the kept one first, so the head names each one
}

export interface FlagCopy {
  cardHead: string | null;
  cardBody: string;
  head: string;
  body: string;
  pronoun: 'it' | 'them';
}

const norm = (s: string): string => s.trim().replace(/\s+/g, ' ').toLowerCase();
const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** "A", "A and B", "A, B and C". */
function joinAnd(list: string[]): string {
  if (list.length <= 1) return list.join('');
  return `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
}

/** "Daughter (4)" when another person shares the name (case-insensitive), else "Son". */
export function personLabel(p: Person, people: Person[]): string {
  const same = people.some((o) => o.id !== p.id && o.name.trim().toLowerCase() === p.name.trim().toLowerCase());
  return same ? `${p.name} (${p.age})` : p.name;
}

/** "Dad and Son"; "A, B and C". */
export function namesLabel(who: Person[], people: Person[]): string {
  return joinAnd(who.map((p) => personLabel(p, people)));
}

interface Hit { index: number; found: string; often: boolean }

function hitsFor(food: string, ingredients: string[], wide: boolean): Hit[] {
  const out: Hit[] = [];
  ingredients.forEach((line, index) => {
    const h = matchFood(food, line, { wide });
    if (h) out.push({ index, found: h.found, often: h.often });
  });
  return out;
}

interface Built { flag: Flag; first: number; hits: Hit[]; indexes: Set<number> }

const sameIds = (a: Person[], b: Person[]): boolean =>
  a.length === b.length && a.every((p) => b.some((o) => o.id === p.id));

/** Flags for the same people whose foods share a family ("tree nuts" and "almonds") become one, keeping the first food. */
function mergeSame(list: Built[], wide: boolean): Built[] {
  const out: Built[] = [];
  for (const b of list) {
    const ids = familiesFor(b.flag.food, { wide }).families.map((f) => f.id);
    const twin = out.find((o) => sameIds(o.flag.people, b.flag.people)
      && familiesFor(o.flag.food, { wide }).families.some((f) => ids.includes(f.id)));
    if (!twin) { out.push(b); continue; }
    const hits = [...twin.hits, ...b.hits].sort((x, y) => x.index - y.index);
    // Keep the food that covers more families ("eggs and dairy" over "milk"); on a tie, the first.
    const covers = (food: string): number => familiesFor(food, { wide }).families.length;
    const food = covers(b.flag.food) > covers(twin.flag.food) ? b.flag.food : twin.flag.food;
    twin.hits = hits;
    twin.first = hits[0].index;
    twin.indexes = new Set(hits.map((h) => h.index));
    twin.flag = {
      ...twin.flag,
      food,
      // The kept food first, then the rest in typed order.
      foods: [...new Set([food, ...(twin.flag.foods ?? [twin.flag.food]), ...(b.flag.foods ?? [b.flag.food])])],
      found: [...new Set(hits.map((h) => h.found))],
      often: hits.every((h) => h.often),
    };
  }
  return out;
}

/**
 * The allergy flags a swapped-in food would raise: it goes on the one shared list, so anyone's allergy counts.
 * The swap sheet and the meal queries both refuse a swap that has any.
 */
export function swapAllergyFlags(swap: { canonical: string } | null | undefined, people: Person[]): Flag[] {
  return swap ? findFlags([swap.canonical], people).filter((f) => f.kind === 'allergy') : [];
}

/** True when a change names one of this person's allergies, in either direction ("almonds" for "tree nuts"). */
export function isAllergyChange(change: PersonChange, person: Person): boolean {
  return (person.allergies ?? []).some((a) => matchFood(a, change.food, { wide: true }) !== null
    || matchFood(change.food, a, { wide: true }) !== null);
}

/** Allergies first, then dislikes; within each, recipe order of the first hit. One flag per (kind, food). */
export function findFlags(ingredients: string[], people: Person[]): Flag[] {
  const build = (kind: Flag['kind']): Built[] => {
    const groups = new Map<string, { food: string; people: Person[] }>();
    for (const p of people) {
      for (const typed of (kind === 'allergy' ? p.allergies : p.dislikes) ?? []) {
        const key = norm(typed);
        if (!key) continue;
        const g = groups.get(key) ?? { food: key, people: [] };
        if (!g.people.includes(p)) g.people.push(p);
        groups.set(key, g);
      }
    }
    const out: Built[] = [];
    for (const g of groups.values()) {
      const hits = hitsFor(g.food, ingredients, kind === 'allergy');
      if (hits.length === 0) continue;
      out.push({
        flag: {
          kind,
          food: g.food,
          found: [...new Set(hits.map((h) => h.found))],
          often: hits.every((h) => h.often),
          people: g.people,
        },
        first: hits[0].index,
        hits,
        indexes: new Set(hits.map((h) => h.index)),
      });
    }
    return mergeSame(out, kind === 'allergy').sort((a, b) => a.first - b.first);
  };

  const allergies = build('allergy');
  // Everything one person is allergic to, by ingredient: their dislike of the same ingredient is not shown.
  const allergic = new Map<string, Set<number>>();
  for (const p of people) {
    const set = new Set<number>();
    for (const a of allergies) if (a.flag.people.includes(p)) a.indexes.forEach((i) => set.add(i));
    allergic.set(p.id, set);
  }
  const dislikes = build('dislike').flatMap((d) => {
    const left = d.flag.people.filter((p) => ![...d.indexes].some((i) => allergic.get(p.id)?.has(i)));
    return left.length === 0 ? [] : [{ ...d, flag: { ...d.flag, people: left } }];
  });
  return [...allergies, ...dislikes].map((x) => x.flag);
}

type Named = { ingredients: string[]; structured?: { canonical: string }[] | null };

/** What to check people's foods against: a meal's canonical names, its vegetarian swap and the foods people swapped in, or a recipe option's names. */
export function ingredientNames(src: Named | Meal): string[] {
  if ('vegSwap' in src) return [...recipeNames(src as Meal), ...swappedInNames(src as Meal)];
  const o = src as Named;
  return o.structured && o.structured.length > 0 ? o.structured.map((s) => s.canonical) : o.ingredients;
}

const withName = (names: string[], name: string | undefined): string[] => (name?.trim() ? [...names, name] : names);

/**
 * What to check allergies against: `ingredientNames` and the dish's own name, last ("Peanut satay noodles" with
 * only "bottled sauce" in its lines). A meal brings its name; a recipe option passes its title.
 */
export function allergyNames(src: Named | Meal, name?: string): string[] {
  return withName(ingredientNames(src), name ?? ('vegSwap' in src ? (src as Meal).name : undefined));
}

/** The meal's own lines and its vegetarian swap. */
function recipeNames(meal: Meal): string[] {
  return [...meal.ingredients.map((i) => i.canonical), ...(meal.vegSwap ? [meal.vegSwap.canonical] : [])];
}

/** The foods people had swapped in for them. */
function swappedInNames(meal: Meal): string[] {
  return (meal.personChanges ?? []).flatMap((c) => (c.action === 'swap' && c.swap ? [c.swap.canonical] : []));
}

/**
 * A meal's flags. Allergies are checked against everything that goes on the list, swapped-in foods too, and the
 * dinner's name.
 * Won't-eat only against the recipe's own lines: a swapped-in food is only in the portions of the people it was
 * swapped in for, so a "leave them out" for anyone else could change nothing on the list. `extra` are more names
 * to check for both (a picked option's own lines).
 */
export function mealFlags(meal: Meal, people: Person[], extra: string[] = []): Flag[] {
  return [
    ...findFlags([...ingredientNames(meal), ...extra, ...withName([], meal.name)], people).filter((f) => f.kind === 'allergy'),
    ...findFlags([...recipeNames(meal), ...extra], people).filter((f) => f.kind === 'dislike'),
  ];
}

/** "8 oz": the recipe's own amount of the first matching ingredient ("2" for unit 'each'); '' when none. */
export function flagAmount(meal: Meal, f: Flag): string {
  for (const line of meal.ingredients) {
    if (!matchFood(f.food, line.canonical, { wide: f.kind === 'allergy' })) continue;
    const n = String(Math.round(line.amount * 100) / 100);
    return line.unit === 'each' ? n : `${n} ${line.unit}`;
  }
  return '';
}

interface AllergyWords {
  key: string; // groups flags that name the same allergy
  label: string; // 'tree nut', 'sesame', or the typed word
  plural: string; // 'tree nuts'
  x: string; // what other ingredients "can have in them": 'nuts', 'milk'
}

// Typed foods that all reach one family read as that family ("almonds": tree nut). Foods that span several families
// ("eggs and dairy", "nuts" and "peanuts"), or reached one through an alias with extras of its own ("gluten"),
// name every part the person typed, in family wording ("Nuts!" reads "nuts"), so a merge never drops one.
function allergyWords(foods: string[]): AllergyWords {
  const fams = new Map<string, Family>();
  let viaAlias = false;
  for (const food of foods) {
    const r = familiesFor(food, { wide: true });
    for (const f of r.families) fams.set(f.id, f);
    viaAlias ||= r.viaAlias;
  }
  if (fams.size !== 1 || viaAlias || foods.some((f) => unknownParts(f).length > 0)) {
    // Two parts that name the same one family ("milk", "dairy") read once, as the first; a wider part ("nuts")
    // never stands in for a narrower one ("peanuts").
    const parts: string[] = [];
    const single = new Set<string>();
    for (const food of foods) {
      const found = allergyParts(food);
      for (const p of found.length > 0 ? found : [{ word: food, ids: [] }]) {
        if (p.ids.length === 1 && single.has(p.ids[0])) continue;
        if (p.ids.length === 1) single.add(p.ids[0]);
        if (!parts.includes(p.word)) parts.push(p.word);
      }
    }
    const label = joinAnd(parts);
    return { key: label, label, plural: label, x: label };
  }
  const [fam] = fams.values();
  const x = fam.id === 'tree_nut' ? 'nuts' : fam.id === 'peanut' ? 'peanuts' : fam.label;
  return { key: fam.id, label: fam.label, plural: fam.plural, x };
}

const isPlural = (text: string): boolean => {
  const last = text.split(' ').pop() ?? '';
  return last !== '' && singular(last) !== last;
};
const verb = (texts: string[]): 'has' | 'have' => (texts.length > 1 || isPlural(texts[0] ?? '') ? 'have' : 'has');

const pronounFor = (f: Flag): 'it' | 'them' => (isPlural(f.found[0] ?? '') ? 'them' : 'it');

const peopleList = (who: Person[], people: Person[]): string => who.map((p) => personLabel(p, people)).join(', ');

interface Group { w: AllergyWords; who: Person[]; entries: { text: string; often: boolean }[] }

function groupAllergies(flags: Flag[]): Group[] {
  const groups = new Map<string, Group>();
  for (const f of flags) {
    if (f.kind !== 'allergy') continue;
    const w = allergyWords(f.foods ?? [f.food]);
    const g = groups.get(w.key) ?? { w, who: [], entries: [] };
    for (const p of f.people) if (!g.who.some((o) => o.id === p.id)) g.who.push(p);
    for (const text of f.found) {
      const seen = g.entries.find((e) => e.text === text);
      if (seen) seen.often = seen.often && f.often;
      else g.entries.push({ text, often: f.often });
    }
    groups.set(w.key, g);
  }
  return [...groups.values()];
}

export function allergyCopy(flags: Flag[], people: Person[]): { head: string; body: string } | null {
  const groups = groupAllergies(flags);
  for (const g of groups) g.who.sort((a, b) => people.findIndex((o) => o.id === a.id) - people.findIndex((o) => o.id === b.id));
  if (groups.length === 0) return null;
  const check = 'so check every label.';
  if (groups.length === 1) {
    const [g] = groups;
    const head = `${capital(g.w.label)} allergy: ${peopleList(g.who, people)}`;
    const texts = g.entries.map((e) => e.text);
    const often = g.entries.filter((e) => e.often).length;
    let lists: string;
    if (often === g.entries.length) {
      lists = `${joinAnd(texts)}, which often ${verb(texts)} ${g.w.x}`;
    } else if (often === 0) {
      lists = joinAnd(texts);
    } else {
      lists = joinAnd(g.entries.map((e) => (e.often ? `${e.text} (often ${verb([e.text])} ${g.w.x})` : e.text)));
    }
    return { head, body: `This recipe lists ${lists}. Other ingredients can have ${g.w.x} in them too, ${check}` };
  }
  const head = groups.map((g) => `${capital(g.w.label)} allergy: ${peopleList(g.who, people)}`).join(' · ');
  const lists = groups.flatMap((g) => g.entries.map((e) => (e.often ? `${e.text} (often ${verb([e.text])} ${g.w.x})` : e.text)));
  return { head, body: `This recipe lists ${joinAnd(lists)}. Other ingredients can have them too, ${check}` };
}

/**
 * The allergy box in the swap sheet, for a food the parent typed or picked there: it names that food, never
 * "This recipe lists", and says it can't be swapped in. Null when nobody is allergic to it.
 */
export function swapAllergyCopy(
  flags: Flag[],
  people: Person[],
  food: string,
  how: 'typed' | 'picked',
): { head: string; body: string } | null {
  const box = allergyCopy(flags, people);
  if (!box) return null;
  const groups = groupAllergies(flags);
  const often = groups.length === 1 && groups[0].entries.every((e) => e.often);
  const which = often
    ? `often ${verb([food])} ${groups[0].w.x}`
    : `matches ${groups.length === 1 ? 'this allergy' : 'these allergies'}`;
  return { head: box.head, body: `You ${how} ${food}, which ${which}, so it can’t be swapped in. Check every label.` };
}

export function flagCopy(f: Flag, people: Person[], amount?: string): FlagCopy {
  const pronoun = pronounFor(f);
  if (f.kind === 'allergy') {
    const w = allergyWords(f.foods ?? [f.food]);
    const box = allergyCopy([f], people) as { head: string; body: string };
    const cardBody = f.often
      ? `${capital(joinAnd(f.found))} often ${verb(f.found)} ${w.plural}. Check labels.`
      : `Lists ${joinAnd(f.found)}. Check labels.`;
    return { cardHead: box.head, cardBody, head: box.head, body: box.body, pronoun };
  }
  const who = namesLabel(f.people, people);
  const first = f.found[0] ?? f.food;
  const has = amount ? `${amount} ${first}` : first;
  const forWho = f.people.length === 1 ? who : 'them';
  return {
    cardHead: null,
    cardBody: `Has ${joinAnd(f.found)}. ${who} won’t eat ${pronoun}.`,
    head: `${who} won’t eat ${f.food}`,
    body: `This has ${has}. Change it just for ${forWho}?`,
    pronoun,
  };
}
