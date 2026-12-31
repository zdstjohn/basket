import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db/types';
import type { VerdictRow } from '@/lib/db/rows';
import type { Dinner, Verdict, Vote } from '@/lib/domain/verdicts';
import { dinnerDate, type Day } from '@/lib/domain/weeks';
import { addDays, isDay } from '@/lib/week/format';

type Sb = SupabaseClient<Database>;

const UNIQUE_VIOLATION = '23505';
const LIMIT = 1000;
const DINNER_LIMIT = 2000;
const VOTES: readonly string[] = ['up', 'down', 'skip'];

/** A row as a verdict; vote values other than up, down and skip are dropped. */
export function toVerdict(row: VerdictRow): Verdict {
  const votes: Record<string, Vote> = {};
  if (row.votes && typeof row.votes === 'object' && !Array.isArray(row.votes)) {
    for (const [id, v] of Object.entries(row.votes)) {
      if (typeof v === 'string' && VOTES.includes(v)) votes[id] = v as Vote;
    }
  }
  return {
    mealId: row.meal_id,
    eatenOn: row.eaten_on,
    status: row.status === 'answered' ? 'answered' : 'skipped',
    votes,
  };
}

/** The household's verdicts, newest dinner first. */
export async function listVerdicts(
  sb: Sb,
  householdId: string,
  opts: { since?: string; mealId?: string } = {},
): Promise<Verdict[]> {
  let q = sb.from('meal_verdicts').select('*').eq('household_id', householdId);
  if (opts.mealId) q = q.eq('meal_id', opts.mealId);
  if (opts.since) q = q.gte('eaten_on', opts.since);
  const { data, error } = await q.order('eaten_on', { ascending: false }).limit(LIMIT);
  if (error) throw new Error(error.message);
  return (data ?? []).map(toVerdict);
}

/**
 * Every dinner the household planned, as a date, newest first. One entry per (meal, date), even when two
 * week rows cover the same date; marked `leftovers` when it was cooked with extra servings. `since` keeps only
 * dates on or after it.
 */
export async function listDinnerDates(
  sb: Sb,
  householdId: string,
  opts: { since?: string; slot?: string } = {},
): Promise<Dinner[]> {
  const slot = opts.slot ?? 'dinner';
  let wq = sb.from('weeks').select('id, week_start').eq('household_id', householdId);
  // A week covers seven days from its start, so an earlier start than since - 6 cannot hold a date on or after since.
  if (opts.since) wq = wq.gte('week_start', addDays(opts.since, -6));
  const { data: weeks, error: weeksError } = await wq.order('week_start', { ascending: false }).limit(LIMIT);
  if (weeksError) throw new Error(weeksError.message);
  if (!weeks || weeks.length === 0) return [];

  // A leftovers night is not a dinner of its own: it is asked about, and counted as made, on its cooking night.
  let mq = sb
    .from('week_meals')
    .select('week_id, day, meal_id, slot, servings_override')
    .eq('household_id', householdId)
    .eq('slot', slot)
    .is('leftover_of', null);
  if (opts.since) mq = mq.in('week_id', weeks.map((w) => w.id));
  // Bounded even with no `since` (Favorites, Add a meal): the newest rows first. week_meals has no date of its own, and a
  // dinner is planned close to when it is eaten, so the order it was saved in stands for its date; 2,000 dinners is
  // over five years of nightly dinners, and only "last had" on a meal not had since then could be lost.
  const { data: meals, error: mealsError } = await mq.order('created_at', { ascending: false }).limit(DINNER_LIMIT);
  if (mealsError) throw new Error(mealsError.message);

  const start = new Map(weeks.map((w) => [w.id, w.week_start]));
  const seen = new Set<string>();
  const out: Dinner[] = [];
  for (const m of meals ?? []) {
    const weekStart = start.get(m.week_id);
    if (!weekStart || m.slot !== slot || !isDay(m.day)) continue;
    const date = dinnerDate(weekStart, m.day as Day);
    if (opts.since && date < opts.since) continue;
    const key = `${m.meal_id}|${date}`;
    // Extra servings on a night are for leftovers (the meal sheet's Leftovers row is the only thing that sets them).
    const leftovers = m.servings_override !== null && m.servings_override !== undefined;
    if (seen.has(key)) {
      const same = out.find((d) => d.mealId === m.meal_id && d.date === date);
      if (same && leftovers) same.leftovers = true;
      continue;
    }
    seen.add(key);
    out.push(leftovers ? { mealId: m.meal_id, date, leftovers: true } : { mealId: m.meal_id, date });
  }
  return out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

/** The date a night's dinner is for, when it is still that meal, was cooked that night and has no answer yet; else null. */
export async function cookedOn(sb: Sb, householdId: string, nightId: string, mealId: string): Promise<string | null> {
  const { data: night, error } = await sb
    .from('week_meals')
    .select('meal_id, day, leftover_of, week_id')
    .eq('household_id', householdId)
    .eq('id', nightId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!night || night.meal_id !== mealId || night.leftover_of !== null || !isDay(night.day)) return null;
  const { data: week, error: weekError } = await sb.from('weeks').select('week_start').eq('id', night.week_id).maybeSingle();
  if (weekError) throw new Error(weekError.message);
  if (!week) return null;
  const date = dinnerDate(week.week_start, night.day as Day);
  const given = await listVerdicts(sb, householdId, { mealId, since: date });
  return given.some((v) => v.eatenOn === date) ? null : date;
}

/** Writes the answer for a dinner. The last write wins, so two phones answering never fail. */
export async function saveVerdict(sb: Sb, householdId: string, d: Dinner, votes: Record<string, Vote>): Promise<void> {
  const { error } = await sb.from('meal_verdicts').upsert(
    { household_id: householdId, meal_id: d.mealId, eaten_on: d.date, status: 'answered', votes },
    { onConflict: 'meal_id,eaten_on' },
  );
  if (error) throw new Error(error.message);
}

/** Records a skip. If somebody already answered (or skipped) this dinner, that is as good as done. */
export async function skipVerdict(sb: Sb, householdId: string, d: Dinner): Promise<void> {
  const { error } = await sb
    .from('meal_verdicts')
    .insert({ household_id: householdId, meal_id: d.mealId, eaten_on: d.date, status: 'skipped' });
  if (error && error.code !== UNIQUE_VIOLATION) throw new Error(error.message);
}
