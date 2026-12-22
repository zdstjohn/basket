import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/db/types";
import type { Household, PersonRow } from "@/lib/db/rows";
import type { Diet, Person } from "@/lib/domain/types";

type Sb = SupabaseClient<Database>;

export type HouseholdPatch = Partial<
  Pick<
    Household,
    "name" | "budget_cents" | "cushion_cents" | "week_start" | "slots" | "time_zone" | "recipe_source" | "kroger_location_id" | "kroger_location_name" | "fulfillment" | "prefer_organic" | "dinner_time"
  >
>;

export type PersonInput = Omit<Person, "id"> & { id?: string };

// people.age is nullable in the database; a Person always has a number.
function toPerson(row: PersonRow): Person {
  return {
    id: row.id,
    name: row.name,
    age: row.age ?? 0,
    diet: row.diet as Diet,
    appetite: Number(row.appetite),
    dislikes: row.dislikes,
    allergies: row.allergies ?? [],
    ...(row.updated_at ? { updatedAt: row.updated_at } : {}),
  };
}

/** The person was changed (or deleted) on another phone after this one read them. Nothing was written. */
export class StalePersonError extends Error {
  constructor(readonly latest: Person | null) {
    super("changed elsewhere");
    this.name = "StalePersonError";
  }
}

/** The household the signed-in user belongs to (row-level security does the filtering). */
export async function getMyHousehold(sb: Sb): Promise<Household | null> {
  const { data, error } = await sb.from("households").select("*").limit(1).maybeSingle();
  // The code travels with the error: 42501 means the request had no session (see getMyHouseholdOnce).
  if (error) throw Object.assign(new Error(error.message), { code: error.code });
  return data ?? null;
}

/** getMyHousehold and how many people it has, in one read (every signed-in page needs both before it can answer). */
export async function getMyHome(sb: Sb): Promise<{ household: Household; people: number } | null> {
  const { data, error } = await sb.from("households").select("*, people(count)").limit(1).maybeSingle();
  if (error) throw Object.assign(new Error(error.message), { code: error.code });
  if (!data) return null;
  const { people, ...household } = data as unknown as Household & { people: { count: number }[] | null };
  return { household: household as Household, people: people?.[0]?.count ?? 0 };
}

/** The household's "Prefer organic" switch as saved now; null when the row can't be read. */
export async function getPreferOrganic(sb: Sb, householdId: string): Promise<boolean | null> {
  const { data, error } = await sb.from("households").select("prefer_organic").eq("id", householdId).maybeSingle();
  if (error) throw new Error(error.message);
  return data?.prefer_organic ?? null;
}

export async function listPeople(sb: Sb, householdId: string): Promise<Person[]> {
  const { data, error } = await sb
    .from("people")
    .select("*")
    .eq("household_id", householdId)
    .order("sort")
    .order("created_at");
  if (error) throw new Error(error.message);
  return (data ?? []).map(toPerson);
}

/**
 * Updates the person when `p.id` is set, otherwise adds them at position `sort`. An update carries the
 * `updatedAt` it read and only writes while the row still has it: if another phone saved in between, nothing is
 * written and a StalePersonError brings the latest row.
 */
export async function upsertPerson(
  sb: Sb,
  householdId: string,
  p: PersonInput,
  sort?: number,
): Promise<Person> {
  const { id, updatedAt, ...fields } = p;
  if (!id) {
    const { data, error } = await sb
      .from("people")
      .insert({ household_id: householdId, ...fields, ...(sort === undefined ? {} : { sort }) })
      .select()
      .single();
    if (error) throw new Error(error.message);
    return toPerson(data);
  }
  let update = sb.from("people").update(fields).eq("id", id);
  // A person read before updated_at existed (an old cached row) saves as before.
  if (updatedAt) update = update.eq("updated_at", updatedAt);
  const { data, error } = await update.select().maybeSingle();
  if (error) throw new Error(error.message);
  if (data) return toPerson(data);
  const latest = await sb.from("people").select("*").eq("id", id).maybeSingle();
  if (latest.error) throw new Error(latest.error.message);
  throw new StalePersonError(latest.data ? toPerson(latest.data) : null);
}

export async function deletePerson(sb: Sb, id: string): Promise<void> {
  const { error } = await sb.from("people").delete().eq("id", id);
  if (error) throw new Error(error.message);
}

export async function updateHousehold(
  sb: Sb,
  id: string,
  patch: HouseholdPatch,
): Promise<void> {
  const { error } = await sb.from("households").update(patch).eq("id", id);
  if (error) throw new Error(error.message);
}

/** Owner only. Makes a one-time invite and returns the full link to share. */
export async function createInviteLink(
  sb: Sb,
  origin: string = window.location.origin,
): Promise<string> {
  const { data, error } = await sb.rpc("create_invite");
  if (error) throw new Error(error.message);
  return `${origin}/invite/${data}`;
}

export async function countPeople(sb: Sb, householdId: string): Promise<number> {
  const { count, error } = await sb
    .from("people")
    .select("id", { count: "exact", head: true })
    .eq("household_id", householdId);
  if (error) throw new Error(error.message);
  return count ?? 0;
}
