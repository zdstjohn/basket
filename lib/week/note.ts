import { personLabel } from '@/lib/domain/flags';
import { hiddenLines, potSwaps, potWords } from '@/lib/domain/hidden-meat';
import { householdServings } from '@/lib/domain/portions';
import { hasChange, liveChanges, meatSkippers } from '@/lib/domain/scaling';
import type { Meal, Person, Role } from '@/lib/domain/types';

const isProtein = (role: Role): boolean => role === 'meat' || role === 'fish';

/** True when the meal has meat or fish for anyone to skip. */
export function hasMeatOrFish(meal: Meal): boolean {
  return !meal.everyoneVegetarian && meal.ingredients.some((i) => isProtein(i.role));
}

/** People who eat none of the meat/fish in this meal: they get the swap (same rule as scaleMeal). */
export function swapPeople(meal: Meal, people: Person[]): Person[] {
  return meatSkippers(meal, people);
}

export function joinNames(people: Person[]): string {
  const names = [...new Set(people.map((p) => p.name))];
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

const num = (n: number): string => String(Math.round(n * 10) / 10);

/** "Daughter (4): no mushrooms", "Daughter (4): zucchini instead of mushrooms", in the order the changes were made. */
export function changeNotes(meal: Meal, people: Person[]): string[] {
  return liveChanges(meal, people).flatMap((c) => {
    const person = people.find((p) => p.id === c.personId);
    if (!person) return [];
    const who = personLabel(person, people);
    if (c.action === 'leave_out') return [`${who}: no ${c.food}`];
    return c.swap ? [`${who}: ${c.swap.canonical} instead of ${c.food}`] : [];
  });
}

/** The people who do not eat something the pot hides (chicken broth, Worcestershire) and have no change on it. */
export function hiddenFor(meal: Meal, people: Person[]): Person[] {
  return people.filter((p) => potSwaps(meal, [p], (who, food) => hasChange(meal, who, food)).length > 0);
}

/**
 * The line under a meal on the week: who eats something else, and leftovers. `sourceUrl` is the meal's link: a meal
 * typed by hand with a line still "Other" may be meat, so it gets no vegetarian line (see `unsureVegetarian`).
 * `double` is true when the night is cooking double (a leftovers night follows it); the note then says "cooking double".
 */
export function dayNote(
  meal: Meal,
  people: Person[],
  servingsOverride: number | null,
  sourceUrl: string | null = null,
  double = false,
): string {
  let main: string | null;
  if (!hasMeatOrFish(meal)) {
    // Chicken broth is no meat line, but nobody can call the dinner vegetarian.
    main = unsureVegetarian(meal, sourceUrl) ? null : hiddenLines(meal.ingredients).length > 0 ? 'Everyone eats this' : 'Everyone vegetarian';
  } else {
    const all = swapPeople(meal, people);
    const swapFood = meal.vegSwap?.canonical;
    // Someone with a change on the swap's own food is named by their change, not here.
    const skipping = swapFood
      ? all.filter((p) => !hasChange(meal, p, swapFood))
      : all;
    if (all.length === 0) main = 'Everyone eats this';
    else if (skipping.length === 0) main = null;
    else if (meal.vegSwap) main = `${joinNames(skipping)}: ${meal.vegSwap.canonical} instead`;
    else main = `${joinNames(skipping)}: no swap yet`;
  }
  // "Mom: use vegetable broth": what the pot needs for the people who eat no meat. Said in place of "Everyone eats this".
  const wanted = potWords(potSwaps(meal, people, (p, food) => hasChange(meal, p, food)));
  const pot = wanted === null ? null : hasMeatOrFish(meal) && main !== null && main !== 'Everyone eats this' ? wanted : `${joinNames(hiddenFor(meal, people))}: ${wanted}`;
  if (pot !== null && main === 'Everyone eats this') main = null;
  const household = householdServings(people);
  const isDouble =
    household > 0 &&
    (double || (servingsOverride !== null && Math.abs(servingsOverride - 2 * household) <= 0.06));
  const extra = servingsOverride === null ? 0 : Math.round((servingsOverride - household) * 10) / 10;
  const servingsNote = isDouble ? ['cooking double'] : extra > 0 ? [`+${num(extra)} for leftovers`] : [];
  const parts = [...(main === null ? [] : [main]), ...(pot === null ? [] : [pot]), ...servingsNote, ...changeNotes(meal, people)];
  return parts.join(' · ');
}

/**
 * A meal typed by hand (no source link) with a line still "Other": nobody said what that line is, so it may be meat.
 * Such a meal is never called Vegetarian (tag or chip).
 */
export function unsureVegetarian(meal: Meal, sourceUrl: string | null | undefined): boolean {
  return !sourceUrl && meal.ingredients.some((i) => i.role === 'other');
}

/** The Favorites tag: Vegetarian, or Veg swap when meat/fish comes with a swap. */
export function mealTag(meal: Meal, sourceUrl: string | null = null): 'vegetarian' | 'swap' | null {
  if (!hasMeatOrFish(meal)) return unsureVegetarian(meal, sourceUrl) || hiddenLines(meal.ingredients).length > 0 ? null : 'vegetarian';
  return meal.vegSwap ? 'swap' : null;
}
