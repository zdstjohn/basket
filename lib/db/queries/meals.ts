import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '@/lib/db/types';
import type { MealRow } from '@/lib/db/rows';
import type { RecipeDraft } from '@/lib/ai/schemas';
import { isAllergyChange, personLabel, swapAllergyFlags } from '@/lib/domain/flags';
import { cleanFacts, cleanMinutes, cleanSteps, METHOD_LABEL } from '@/lib/domain/method';
import type { CookMethod, IngredientLine, Meal, MealFacts, Person, PersonChange, VegSwap } from '@/lib/domain/types';
import { matchFood } from '@/lib/domain/families';
import { cleanFoodName, cleanLines, readLine } from '@/lib/domain/food-name';
import { readPersonChange } from '@/lib/domain/person-change';
import { cleanPrep, findPrep, type PrepItem } from '@/lib/domain/prep';
import { mealTag } from '@/lib/week/note';

type Sb = SupabaseClient<Database>;

export type MealPhoto = { path: string } | { url: string; credit: string; creditUrl: string };
export type FavoriteFilter = 'vegetarian' | 'under15' | 'most';

/** "Under $15" keeps meals that cost this much or less for the household. */
export const UNDER_15_CENTS = 1500;

const SIGNED_URL_SECONDS = 3600;
/** A signed link is reused for 50 minutes, so a realtime reload keeps the same src and the browser keeps its cached image. */
const REUSE_MS = 50 * 60 * 1000;
const signedLinks = new Map<string, { url: string; at: number }>();

/** Browser only: on a server the map would be shared between every signed-in user's requests. */
const canReuseLinks = (): boolean => typeof window !== 'undefined';

function freshLink(path: string): string | null {
  if (!canReuseLinks()) return null;
  const hit = signedLinks.get(path);
  return hit && Date.now() - hit.at <= REUSE_MS ? hit.url : null;
}
/** Links signed by the server for the page a visit opens on: kept, so the first read here does not sign new ones and load each photo twice. */
export function rememberLinks(meals: Pick<MealRow, 'id' | 'photo_path' | 'photo_url'>[], photos: Record<string, string | null>): void {
  for (const m of meals) {
    const link = photos[m.id];
    // A link that could not be signed is the recipe's own photo, which is not this path's.
    if (m.photo_path && link && link !== m.photo_url) rememberLink(m.photo_path, link);
  }
}
function rememberLink(path: string, url: string): void {
  if (!canReuseLinks()) return;
  signedLinks.set(path, { url, at: Date.now() });
}

/** Reads the saved changes one by one: an entry that does not check out is dropped, never the whole list. */
function parseChanges(raw: unknown): PersonChange[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry) => {
    const change = readPersonChange(entry);
    return change ? [change] : [];
  });
}

/** A database row as the pure meal the scaling and note code works on. */
export function toMeal(row: MealRow): Meal {
  return {
    id: row.id,
    name: row.name,
    baseServings: Number(row.base_servings),
    // Dinners saved before the names were tidied are read the way a new one would be saved. A line that is only prep
    // words ("into strips") keeps its words: dropping it here would hide that the dinner has meat in it.
    ingredients: Array.isArray(row.ingredients) ? (row.ingredients as unknown as IngredientLine[]).map((l) => (typeof l?.canonical === 'string' ? readLine(l) : l)) : [],
    vegSwap: (row.veg_swap as unknown as VegSwap | null) ?? null,
    everyoneVegetarian: row.everyone_vegetarian,
    isFavorite: row.is_favorite,
    personChanges: parseChanges(row.person_changes),
  };
}

/** The meal's facts as saved, read back through the same cleaners that wrote them. */
export function toFacts(row: MealRow): MealFacts {
  return cleanFacts({
    steps: row.steps,
    totalMinutes: row.total_minutes,
    method: row.method,
    makeAhead: row.make_ahead,
    rating: row.rating === null ? null : Number(row.rating),
    ratingCount: row.rating_count,
    likes: row.likes,
  });
}

type PrepSource = Pick<MealRow, 'name' | 'steps' | 'ingredients' | 'method' | 'total_minutes'>;

/** What this meal needs done ahead, worked out from what is saved on it (read through the same cleaners). */
export function prepFor(row: PrepSource): PrepItem[] {
  const facts = cleanFacts({ steps: row.steps, totalMinutes: row.total_minutes, method: row.method });
  const raw: unknown = row.ingredients;
  const lines = Array.isArray(raw)
    ? cleanLines(
        raw.filter(
          (l): l is IngredientLine => typeof l === 'object' && l !== null && typeof (l as { canonical?: unknown }).canonical === 'string',
        ),
      )
    : [];
  return findPrep({ name: row.name, steps: facts.steps, ingredients: lines, method: facts.method, totalMinutes: facts.totalMinutes });
}

/** The household's own list of what to do ahead. From now on the recipe never changes it. */
export async function setMealPrep(sb: Sb, mealId: string, items: PrepItem[]): Promise<MealRow> {
  return updateMeal(sb, mealId, { prep: cleanPrep(items) as unknown as Json, prep_by_hand: true });
}

/**
 * Works out the meal's list again from what is saved on it now, after its steps, method, time or ingredients changed.
 * A list the household edited by hand is never touched: the write also needs prep_by_hand still false.
 */
export async function refreshPrep(sb: Sb, mealId: string): Promise<void> {
  const { data, error } = await sb
    .from('meals')
    .select('name, steps, ingredients, method, total_minutes, prep_by_hand')
    .eq('id', mealId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data || data.prep_by_hand !== false) return;
  const { error: writeError } = await sb
    .from('meals')
    .update({ prep: prepFor(data) as unknown as Json })
    .eq('id', mealId)
    .eq('prep_by_hand', false);
  if (writeError) throw new Error(writeError.message);
}

/**
 * The time and method the household set by hand. Only the fields given are written (the facts sheet passes what it
 * changed), so a backfill that landed while the sheet was open keeps what it wrote. Nothing given, nothing written:
 * null. Minutes go through cleanMinutes; anything outside 1–2,880 is no time.
 */
export async function setMealFacts(
  sb: Sb,
  mealId: string,
  patch: { totalMinutes?: number | null; method?: CookMethod | null; makeAhead?: boolean },
): Promise<MealRow | null> {
  const update: Database['public']['Tables']['meals']['Update'] = {};
  if (patch.totalMinutes !== undefined) update.total_minutes = cleanMinutes(patch.totalMinutes);
  if (patch.method !== undefined) {
    update.method = patch.method !== null && Object.hasOwn(METHOD_LABEL, patch.method) ? patch.method : null;
  }
  if (patch.makeAhead !== undefined) update.make_ahead = patch.makeAhead === true;
  if (Object.keys(update).length === 0) return null;
  const row = await updateMeal(sb, mealId, update);
  // The facts are saved; a list that could not be worked out again is worked out on the next change.
  await refreshPrep(sb, mealId).catch(() => {});
  return row;
}

type AllergyRow = { id: string; name?: string | null; age?: number | null; allergies: string[] | null; dislikes?: string[] | null };

/**
 * Everyone's allergies: the household's people, or with no household given, every person this user can read
 * (row-level security keeps that to their own household). Not read when there are no changes to check.
 */
async function allergiesOf(sb: Sb, changes: PersonChange[], householdId?: string): Promise<AllergyRow[]> {
  if (changes.length === 0) return [];
  const all = sb.from('people').select('id, name, age, allergies, dislikes');
  const { data, error } = await (householdId ? all.eq('household_id', householdId) : all);
  if (error) throw new Error(error.message);
  return Array.isArray(data) ? (data as AllergyRow[]) : [];
}

const asPerson = (r: AllergyRow): Person => ({
  id: r.id, name: r.name ?? '', age: r.age ?? 0, diet: 'none', appetite: 1, dislikes: r.dislikes ?? [], allergies: r.allergies ?? [],
});

const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** A swapped-in food that matches someone's allergy. Refused, as the swap sheet refuses it; phones on older code may still send one. */
export class AllergySwapError extends Error {
  /** `alreadyFor`: the swap was saved earlier, for this person, and an allergy added since matches it. */
  constructor(readonly food: string, readonly alreadyFor?: string) {
    super(
      alreadyFor
        ? `${capital(food)} is already swapped in for ${alreadyFor} and now matches an allergy. Change that first.`
        : `${capital(food)} matches an allergy in your household, so it can’t be swapped in. Pick something else, and check every label.`,
    );
    this.name = 'AllergySwapError';
  }
}

const hitsAllergy = (c: PersonChange, people: Person[]): boolean =>
  c.action === 'swap' && !!c.swap && swapAllergyFlags(c.swap, people).length > 0;

/** Throws AllergySwapError for the first swap whose food is on anyone's allergy list (same matching as the swap sheet). */
function refuseAllergySwaps(changes: PersonChange[], rows: AllergyRow[]): void {
  const people = rows.map(asPerson);
  for (const c of changes) if (hitsAllergy(c, people)) throw new AllergySwapError(c.swap!.canonical);
}

/** The same change: who, which food, what is done, and what is swapped in. */
const sameChange = (a: PersonChange, b: PersonChange): boolean =>
  a.personId === b.personId && a.food === b.food && a.action === b.action && a.swap?.canonical === b.swap?.canonical;

type MealsInsert = Database['public']['Tables']['meals']['Insert'];

/** What a family recipe keeps beside the recipe: its photos (storage paths), who it is from and the note written on it. */
export interface MealCard {
  paths: string[];
  from: string | null;
  note: string | null;
}

export type SaveMealDraft = Omit<RecipeDraft, 'personChanges' | keyof MealFacts> &
  Partial<Pick<RecipeDraft, 'personChanges' | keyof MealFacts>> & {
    isFavorite: boolean;
    everyoneVegetarian?: boolean;
    card?: MealCard;
    /** Saved to go beside a dinner: never planned as one. */
    isSide?: boolean;
    /** One of Basket's own quick sides. */
    sideKey?: string;
  };

/** The meal's facts as columns, cleaned so no recipe can trip a table check. Checked now when it has steps or a time. */
function factColumns(draft: { [K in keyof MealFacts]?: unknown }) {
  const f = cleanFacts(draft);
  return {
    steps: f.steps as MealsInsert['steps'],
    total_minutes: f.totalMinutes,
    method: f.method,
    make_ahead: f.makeAhead,
    rating: f.rating,
    rating_count: f.ratingCount,
    likes: f.likes,
    facts_checked_at: f.steps !== null || f.totalMinutes !== null ? new Date().toISOString() : null,
  };
}

export async function saveMeal(sb: Sb, householdId: string, draft: SaveMealDraft): Promise<MealRow> {
  // A meal typed by hand can be stored as a draft with no lines yet, but never saved as a meal without one.
  if (!Array.isArray(draft.ingredients) || draft.ingredients.length === 0) throw new Error('A meal needs at least one ingredient');
  // A name that is only prep words ("into strips") is never saved as a food: the line is dropped, and the rest is kept.
  const ingredients = cleanLines(draft.ingredients);
  if (ingredients.length === 0) throw new Error('A meal needs at least one ingredient');
  const swapName = draft.vegSwap ? cleanFoodName(draft.vegSwap.canonical) : null;
  const vegSwap = draft.vegSwap && swapName ? { ...draft.vegSwap, canonical: swapName } : null;
  // A change that names someone's allergy is dropped here, as setPersonChanges refuses it: an allergy is only warned about.
  const wanted = draft.personChanges ?? [];
  const rows = await allergiesOf(sb, wanted, householdId);
  const kept = wanted.filter((c) => {
    const row = rows.find((r) => r.id === c.personId);
    return !row || !isAllergyChange(c, asPerson(row));
  });
  // A food swapped in that is anyone's allergy is refused, and nothing is saved.
  refuseAllergySwaps(kept, rows);
  const facts = factColumns(draft);
  // What to do ahead, from what is saved. prep_by_hand keeps its default (false), so later recipe changes update it.
  const prep = prepFor({
    name: draft.name,
    steps: facts.steps as MealRow['steps'],
    ingredients: ingredients as unknown as MealRow['ingredients'],
    method: facts.method,
    total_minutes: facts.total_minutes,
  });
  const { data, error } = await sb
    .from('meals')
    .insert({
      household_id: householdId,
      name: draft.name,
      base_servings: draft.baseServings,
      ingredients: ingredients as unknown as Database['public']['Tables']['meals']['Insert']['ingredients'],
      veg_swap: vegSwap as unknown as Database['public']['Tables']['meals']['Insert']['veg_swap'],
      everyone_vegetarian: draft.everyoneVegetarian ?? false,
      is_favorite: draft.isFavorite,
      source_url: draft.sourceUrl,
      photo_url: draft.photo?.url ?? null,
      photo_credit: draft.photo?.credit ?? null,
      photo_credit_url: draft.photo?.creditUrl ?? null,
      person_changes: kept as unknown as Database['public']['Tables']['meals']['Insert']['person_changes'],
      ...facts,
      prep: prep as unknown as Json,
      ...(draft.card
        ? { card_paths: draft.card.paths, recipe_from: draft.card.from?.trim() || null, card_note: draft.card.note?.trim() || null }
        : {}),
      // Sent only when set, so a dinner is the same insert as before.
      ...(draft.isSide ? { is_side: true } : {}),
      ...(draft.sideKey ? { side_key: draft.sideKey } : {}),
    })
    .select()
    .single();
  if (error) throw new Error(error.message);
  return data;
}

export async function updateMeal(
  sb: Sb,
  id: string,
  patch: Database['public']['Tables']['meals']['Update'],
): Promise<MealRow> {
  const { data, error } = await sb.from('meals').update(patch).eq('id', id).select().single();
  if (error) throw new Error(error.message);
  // New ingredients can change what is done ahead (a frozen food to thaw). A hand-edited list is left alone.
  if (patch.ingredients !== undefined) await refreshPrep(sb, id).catch(() => {});
  return data;
}

/** The change for this person and food becomes `next`; any other change stays. */
export function withChange(changes: PersonChange[], next: PersonChange): PersonChange[] {
  const same = (c: PersonChange): boolean => c.personId === next.personId && c.food === next.food;
  return changes.some(same) ? changes.map((c) => (same(c) ? next : c)) : [...changes, next];
}

export function withoutChange(changes: PersonChange[], personId: string, food: string): PersonChange[] {
  return changes.filter((c) => !(c.personId === personId && c.food === food));
}

/**
 * Saves who leaves out or swaps what. A change for a food the person is allergic to is refused:
 * an allergy is never left out or swapped, only warned about. So is a swap that brings in anyone's allergy.
 */
export async function setPersonChanges(sb: Sb, mealId: string, changes: PersonChange[]): Promise<MealRow> {
  const clean = changes.map((c) => {
    const change = readPersonChange(c);
    if (!change) throw new Error('Not a change to a dinner');
    return change;
  });
  // Only what this save changes is checked as a new choice; what was saved before is checked for what has changed since.
  const { data: current, error } = await sb.from('meals').select('person_changes').eq('id', mealId).maybeSingle();
  if (error) throw new Error(error.message);
  const saved = parseChanges(current?.person_changes);
  const isSaved = (c: PersonChange): boolean => saved.some((s) => sameChange(s, c));
  const rows = await allergiesOf(sb, clean);
  const people = rows.map(asPerson);
  const ownAllergy = (c: PersonChange): boolean => {
    const p = people.find((o) => o.id === c.personId);
    return !!p && isAllergyChange(c, p);
  };
  const fresh = clean.filter((c) => !isSaved(c));
  for (const c of fresh) {
    if (ownAllergy(c)) throw new Error(`${c.food} is an allergy, so it can’t be left out or swapped`);
  }
  refuseAllergySwaps(fresh, rows);
  // A saved change on a food that has since become that person's allergy is dropped: an allergy is never left out or
  // swapped, and no won't-eat box is shown for an allergy to take it back from.
  const kept = clean.filter((c) => !isSaved(c) || !ownAllergy(c));
  // A saved swap that an allergy added since now matches, for someone deleted or who no longer won't eat that food,
  // has no box left to change it from: it is dropped, so it never blocks every other change to the meal.
  const stillFlagged = (c: PersonChange): boolean => {
    const p = people.find((o) => o.id === c.personId);
    return !!p && p.dislikes.some((d) => matchFood(d, c.food) !== null || matchFood(c.food, d) !== null);
  };
  const live = kept.filter((c) => !(isSaved(c) && hitsAllergy(c, people) && !stillFlagged(c)));
  // A saved swap that an allergy added since now matches is not kept quietly: it is named, to be changed first.
  const stale = live.find((c) => isSaved(c) && hitsAllergy(c, people));
  if (stale) {
    const who = people.find((p) => p.id === stale.personId);
    throw new AllergySwapError(stale.swap!.canonical, who ? personLabel(who, people) : 'someone');
  }
  return updateMeal(sb, mealId, { person_changes: live as unknown as Database['public']['Tables']['meals']['Update']['person_changes'] });
}

/** Either an uploaded photo (a storage path) or a picture from a recipe page, which keeps its credit. */
export async function setMealPhoto(sb: Sb, mealId: string, photo: MealPhoto): Promise<MealRow> {
  const patch =
    'path' in photo
      ? { photo_path: photo.path, photo_preview: null, photo_width: null }
      : {
          photo_url: photo.url,
          photo_credit: photo.credit,
          photo_credit_url: photo.creditUrl,
          photo_path: null,
          photo_preview: null,
          photo_width: null,
        };
  return updateMeal(sb, mealId, patch);
}

/** The picture to show for a meal: a signed link for an upload, otherwise the recipe page's image. */
export async function mealPhotoSrc(
  sb: Sb,
  meal: Pick<MealRow, 'photo_path' | 'photo_url'>,
): Promise<string | null> {
  if (meal.photo_path) {
    const reused = freshLink(meal.photo_path);
    if (reused) return reused;
    const { data } = await sb.storage.from('meal-photos').createSignedUrl(meal.photo_path, SIGNED_URL_SECONDS);
    if (data?.signedUrl) {
      rememberLink(meal.photo_path, data.signedUrl);
      return data.signedUrl;
    }
  }
  return meal.photo_url;
}

/** `mealPhotoSrc` for many meals at once (one signing call), keyed by meal id. */
export async function mealPhotoSrcs(
  sb: Sb,
  meals: Pick<MealRow, 'id' | 'photo_path' | 'photo_url'>[],
): Promise<Record<string, string | null>> {
  const out: Record<string, string | null> = {};
  const signed = new Map<string, string>();
  const missing = new Set<string>();
  for (const m of meals) {
    if (!m.photo_path) continue;
    const reused = freshLink(m.photo_path);
    if (reused) signed.set(m.photo_path, reused);
    else missing.add(m.photo_path);
  }
  if (missing.size > 0) {
    const { data } = await sb.storage.from('meal-photos').createSignedUrls([...missing], SIGNED_URL_SECONDS);
    for (const r of data ?? []) {
      if (!r.path || !r.signedUrl) continue;
      signed.set(r.path, r.signedUrl);
      rememberLink(r.path, r.signedUrl);
    }
  }
  for (const m of meals) {
    out[m.id] = (m.photo_path && signed.get(m.photo_path)) || m.photo_url;
  }
  return out;
}

/** Signed links for a recipe's card photos, in order. A photo that cannot be signed is left out. */
export async function cardPhotoSrcs(sb: Sb, paths: string[]): Promise<string[]> {
  if (paths.length === 0) return [];
  const missing = paths.filter((p) => freshLink(p) === null);
  const signed = new Map<string, string>();
  if (missing.length > 0) {
    const { data, error } = await sb.storage.from('meal-photos').createSignedUrls(missing, SIGNED_URL_SECONDS);
    if (error) throw new Error(error.message);
    for (const r of data ?? []) {
      if (!r.path || !r.signedUrl) continue;
      signed.set(r.path, r.signedUrl);
      rememberLink(r.path, r.signedUrl);
    }
  }
  return paths.flatMap((p) => signed.get(p) ?? freshLink(p) ?? []);
}

export async function getMeals(sb: Sb, ids: string[]): Promise<MealRow[]> {
  if (ids.length === 0) return [];
  const { data, error } = await sb.from('meals').select('*').in('id', ids);
  if (error) throw new Error(error.message);
  return data ?? [];
}

/**
 * Narrows favorites. `q` matches the meal name and ingredient names. `most` keeps meals
 * made at least once, most-made first. `under15` uses `costs` (cents per meal id, null when
 * a line has no price) and keeps only meals priced at $15 or less; without `costs` it keeps everything.
 */
export function filterFavorites(
  rows: MealRow[],
  opts: { q?: string; filter?: FavoriteFilter; costs?: ReadonlyMap<string, number | null> } = {},
): MealRow[] {
  let out = rows;
  const q = opts.q?.trim().toLowerCase();
  if (q) {
    out = out.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        (r.ingredients as unknown as IngredientLine[]).some((i) => i.canonical.toLowerCase().includes(q)),
    );
  }
  if (opts.filter === 'vegetarian') {
    out = out.filter((r) => {
      const m = toMeal(r);
      return mealTag(m, r.source_url) === 'vegetarian';
    });
  } else if (opts.filter === 'under15' && opts.costs) {
    const costs = opts.costs;
    out = out.filter((r) => {
      const c = costs.get(r.id);
      return c !== undefined && c !== null && c <= UNDER_15_CENTS;
    });
  } else if (opts.filter === 'most') {
    out = out.filter((r) => r.times_planned > 0).sort((a, b) => b.times_planned - a.times_planned);
  }
  return out;
}

/** Favorites, newest first, narrowed by `opts` (see `filterFavorites`). */
export async function listFavorites(
  sb: Sb,
  householdId: string,
  opts: { q?: string; filter?: FavoriteFilter } = {},
): Promise<MealRow[]> {
  const { data, error } = await sb
    .from('meals')
    .select('*')
    .eq('household_id', householdId)
    .eq('is_favorite', true)
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return filterFavorites(data ?? [], opts);
}

/** Every dinner the household has ever saved, favorite or not, newest first. Sides are not dinners. */
export async function listRecipes(sb: Sb, householdId: string): Promise<MealRow[]> {
  const { data, error } = await sb
    .from('meals')
    .select('*')
    .eq('household_id', householdId)
    .eq('is_side', false)
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return data ?? [];
}

/** Every saved meal of the household that has a link (favorite or not), for the search cards' "You’ve made this." */
export async function listMealsBySource(
  sb: Sb,
  householdId: string,
): Promise<{ id: string; source_url: string; times_planned: number }[]> {
  const { data, error } = await sb
    .from('meals')
    .select('id, source_url, times_planned')
    .eq('household_id', householdId)
    .not('source_url', 'is', null);
  if (error) throw new Error(error.message);
  return (data ?? []).flatMap((r) => (r.source_url ? [{ id: r.id, source_url: r.source_url, times_planned: r.times_planned }] : []));
}

/**
 * Saves steps the family typed or pasted. `was` is what the screen showed: null or [] adds them only where the meal has
 * none; otherwise it changes them only while the meal still has those steps. Returns the steps the meal has now.
 * The steps are never logged. Nothing else on the meal is written.
 */
export async function setMealSteps(sb: Sb, mealId: string, steps: string[], was: string[] | null): Promise<string[]> {
  const cleaned = cleanSteps(steps);
  if (cleaned === null) throw new Error('no_steps');
  const base = sb.from('meals').update({ steps: cleaned }).eq('id', mealId);
  // Not a whole-list match: that would put up to 30,000 characters in the request's address. The count, the first and the
  // last step say the meal still has what the screen showed.
  const { error } =
    was === null || was.length === 0
      ? await base.is('steps->>0', null)
      : await base
          .eq('steps->>0', was[0])
          .eq(`steps->>${was.length - 1}`, was[was.length - 1])
          .is(`steps->>${was.length}`, null);
  if (error) throw new Error(error.message);
  // The steps are saved; what to do ahead follows them unless the household set it by hand.
  await refreshPrep(sb, mealId).catch(() => {});
  const { data, error: readError } = await sb.from('meals').select('steps').eq('id', mealId).single();
  if (readError) throw new Error(readError.message);
  const now = cleanSteps(data?.steps);
  if (now === null) throw new Error('That didn’t save.');
  return now;
}
