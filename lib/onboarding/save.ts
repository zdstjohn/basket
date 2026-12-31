import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/db/types";
import { updateHousehold } from "@/lib/db/queries/household";
import type { Person } from "@/lib/domain/types";

export interface OnboardingInput {
  name: string;
  people: Omit<Person, "id">[];
  budgetCents: number;
  cushionCents: number;
}

/**
 * Saves the onboarding form and is safe to run again after a partial failure:
 * the household is created only when there is none yet, people are added only
 * if the household has none, and the budget update is idempotent. `progress` is kept
 * by the caller between runs: once this form's people are in, a later run changes them
 * instead (an allergy added after going back a step is never lost).
 */
export async function saveOnboarding(
  sb: SupabaseClient<Database>,
  input: OnboardingInput,
  existingHouseholdId: string | null,
  progress: { peopleSaved: boolean } = { peopleSaved: false },
): Promise<string> {
  let id = existingHouseholdId;
  if (!id) {
    const { data, error } = await sb.rpc("create_household", { p_name: input.name });
    if (error) throw new Error(error.message);
    id = data;
  }

  const fields = (p: OnboardingInput["people"][number]) => ({
    name: p.name,
    age: p.age,
    diet: p.diet,
    appetite: p.appetite,
    dislikes: p.dislikes,
    allergies: p.allergies ?? [],
  });
  if (progress.peopleSaved) {
    const saved = await sb.from("people").select("id").eq("household_id", id).order("sort");
    if (saved.error) throw new Error(saved.error.message);
    const rows = saved.data ?? [];
    for (const [sort, p] of input.people.entries()) {
      const { error } = rows[sort]
        ? await sb.from("people").update(fields(p)).eq("id", rows[sort].id)
        : await sb.from("people").insert({ household_id: id, ...fields(p), sort });
      if (error) throw new Error(error.message);
    }
    const extra = rows.slice(input.people.length).map((r) => r.id);
    if (extra.length > 0) {
      const { error } = await sb.from("people").delete().in("id", extra);
      if (error) throw new Error(error.message);
    }
    await updateHousehold(sb, id, { name: input.name, budget_cents: input.budgetCents, cushion_cents: input.cushionCents });
    return id;
  }

  const { count, error: countError } = await sb
    .from("people")
    .select("id", { count: "exact", head: true })
    .eq("household_id", id);
  if (countError) throw new Error(countError.message);

  if (!count) {
    const { error } = await sb.from("people").insert(
      input.people.map((p, sort) => ({
        household_id: id,
        ...fields(p),
        sort,
      })),
    );
    if (error) throw new Error(error.message);
    progress.peopleSaved = true;
  }

  await updateHousehold(sb, id, {
    budget_cents: input.budgetCents,
    cushion_cents: input.cushionCents,
  });
  return id;
}
