import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db/types';
import { listPeople } from '@/lib/db/queries/household';
import { getMeals, mealPhotoSrcs, toFacts, toMeal } from '@/lib/db/queries/meals';
import { mealsNeedingFacts } from '@/lib/list/facts-client';
import { siteName } from '@/lib/recipes/sites';
import type { CookSnapshot } from '@/lib/cook/store';

// Opening a recipe for Cook mode: what to read, and what to do when the network or the steps are missing.
// No React and no Next here. The page's address is read once by the screen and handed to readCookParams.

type Sb = SupabaseClient<Database>;

export type CookState =
  | { kind: 'loading'; gettingSteps: boolean }
  | { kind: 'ready'; snap: CookSnapshot; fromPhone: boolean; kept: boolean }
  | { kind: 'offline_missing' }
  | { kind: 'error' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** meal: a uuid (required); night: a uuid or null. Anything else → null. */
export function readCookParams(search: string): { mealId: string; nightId: string | null } | null {
  const p = new URLSearchParams(search);
  const mealId = p.get('meal');
  if (mealId === null || !UUID.test(mealId)) return null;
  const night = p.get('night');
  return { mealId, nightId: night !== null && UUID.test(night) ? night : null };
}

/**
 * Its reads run together. The meal (null when this household has no such meal), the people, and the night's
 * servings_override when that week_meals row is this meal's. Every nullable field is written as null, never left out:
 * the phone's copy is checked strictly when it is read back.
 */
export async function fetchCookSnapshot(sb: Sb, householdId: string, mealId: string, nightId: string | null): Promise<CookSnapshot | null> {
  const [rows, people, night] = await Promise.all([
    getMeals(sb, [mealId]),
    listPeople(sb, householdId),
    nightId === null
      ? Promise.resolve(null)
      : sb
          .from('week_meals')
          .select('meal_id, servings_override')
          .eq('id', nightId)
          .maybeSingle()
          .then(({ data, error }) => {
            if (error) throw new Error(error.message);
            return data;
          }),
  ]);
  const row = rows.find((r) => r.id === mealId && r.household_id === householdId);
  if (!row) return null;
  const facts = toFacts(row);
  // Without its photo the recipe still opens: a failed link is no photo.
  const src = await mealPhotoSrcs(sb, [row]).then((all) => all[row.id] ?? null, () => row.photo_url);
  const override = night && night.meal_id === mealId && night.servings_override !== null ? Number(night.servings_override) : null;
  return {
    v: 1,
    mealId,
    meal: toMeal(row),
    steps: facts.steps && facts.steps.length > 0 ? facts.steps : null,
    totalMinutes: facts.totalMinutes ?? null,
    sourceUrl: row.source_url ?? null,
    sourceName: siteName(row.source_url ?? null),
    people,
    servingsOverride: override !== null && Number.isFinite(override) ? override : null,
    needsFacts: mealsNeedingFacts([row]).length > 0,
    photo: src ? { src, preview: row.photo_preview ?? null, width: row.photo_width ?? null } : null,
    card: row.card_paths?.length ? { paths: row.card_paths, from: row.recipe_from ?? null } : null,
  };
}

/** How long the steps are given to be found before the recipe opens without them. */
export const FILL_WAIT_MS = 6000;
/** How long a recipe that is on the phone waits on the network before the phone's copy opens (the worker's SLOW_MS). */
export const SLOW_MS = 4000;
/** The longest a recipe that is not on the phone waits on the network before the error shows (the data timeout). */
export const FETCH_CAP_MS = 12_000;

export async function loadCook(deps: {
  mealId: string;
  fetch: () => Promise<CookSnapshot | null>;
  cached: () => CookSnapshot | null;
  /** A place is saved for this meal today: she is mid-cook. */
  placeToday: boolean;
  save: (s: CookSnapshot) => boolean;
  fill: (mealId: string) => Promise<unknown>;
  wait: (ms: number) => Promise<void>;
  online: () => boolean;
  onGettingSteps: () => void;
  /** A background refresh landed. */
  onFresh: (s: CookSnapshot, kept: boolean) => void;
}): Promise<CookState> {
  const held = deps.cached();
  if (held && deps.placeToday) {
    // Mid-cook: the phone's copy opens at once; the network only refreshes it for next time.
    void (async () => {
      try {
        const fresh = await deps.fetch();
        if (fresh) deps.onFresh(fresh, deps.save(fresh));
      } catch {
        // A background failure changes nothing.
      }
    })();
    return { kind: 'ready', snap: held, fromPhone: true, kept: true };
  }

  // No signal: the phone's answer, at once. Supabase retries a failed read three times (about 7 s) otherwise.
  if (!deps.online()) return held ? { kind: 'ready', snap: held, fromPhone: true, kept: true } : { kind: 'offline_missing' };

  // A weak signal: the read races a wait. With a copy on the phone, that copy opens after SLOW_MS and the read, when it
  // lands, is saved and refreshes the screen. With no copy, the error shows by FETCH_CAP_MS.
  const fetching = deps.fetch();
  type Got = { k: 'got'; snap: CookSnapshot | null } | { k: 'failed' } | { k: 'slow' };
  const first = await Promise.race<Got>([
    fetching.then((s): Got => ({ k: 'got', snap: s }), (): Got => ({ k: 'failed' })),
    deps.wait(held ? SLOW_MS : FETCH_CAP_MS).then((): Got => ({ k: 'slow' })),
  ]);
  if (first.k === 'slow') {
    if (!held) return { kind: 'error' };
    void fetching.then(
      (fresh) => {
        if (fresh) deps.onFresh(fresh, deps.save(fresh));
      },
      () => undefined, // A late failure changes nothing.
    );
    return { kind: 'ready', snap: held, fromPhone: true, kept: true };
  }
  if (first.k === 'failed') {
    const kept = deps.cached();
    if (kept) return { kind: 'ready', snap: kept, fromPhone: true, kept: true };
    return deps.online() ? { kind: 'error' } : { kind: 'offline_missing' };
  }
  let snap = first.snap;
  if (!snap) return { kind: 'error' };

  if (snap.needsFacts) {
    deps.onGettingSteps();
    await Promise.race([deps.fill(deps.mealId).catch(() => undefined), deps.wait(FILL_WAIT_MS)]);
    try {
      const again = await deps.fetch();
      if (again) snap = again;
    } catch {
      // The first snapshot stands.
    }
  }
  return { kind: 'ready', snap, fromPhone: false, kept: deps.save(snap) };
}
