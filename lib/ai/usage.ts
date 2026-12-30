import { fakeOn } from '@/lib/fake';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db/types';

type Sb = SupabaseClient<Database>;
type Price = { in: number; out: number };
type Prices = Record<string, unknown>;

const DEFAULT_PRICES: Prices = { 'anthropic/claude-haiku-5.5': { in: 10, out: 50 } };
// A model nobody priced is charged at a deliberately high rate so the cap still bites.
const UNKNOWN_MODEL_PRICE: Price = { in: 300, out: 1500 };

function prices(): Prices {
  const raw = process.env.AI_PRICES_JSON;
  if (!raw) return DEFAULT_PRICES;
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Prices) : DEFAULT_PRICES;
  } catch {
    return DEFAULT_PRICES;
  }
}

/**
 * The price set for a model, or the high unknown-model rate. A malformed entry (wrong keys, strings)
 * would make the cost NaN, which the table refuses, and then the cap and the shared pool stop counting.
 */
function priceFor(model: string): Price {
  const p = prices()[model] as { in?: unknown; out?: unknown } | null | undefined;
  if (p && typeof p.in === 'number' && Number.isFinite(p.in) && typeof p.out === 'number' && Number.isFinite(p.out)) {
    return { in: p.in, out: p.out };
  }
  return UNKNOWN_MODEL_PRICE;
}

/** What ai_gate (migration 0008) answers. Only 'ok' lets the paid call go ahead. */
export type GateResult = 'ok' | 'cap' | 'slow' | 'busy' | 'not_member';
const GATE_RESULTS: readonly string[] = ['ok', 'cap', 'slow', 'busy', 'not_member'];

/**
 * What each paid route reserves up front, in cents (about a call's worst case; the real cost is
 * recorded afterwards and the hold ages out after 90 seconds). A draft is up to two model calls plus a
 * photo search; identify is a vision call plus up to two searches; fridge is one vision call on a bigger photo;
 * a search is up to two Brave calls; new recipes are up to two Spoonacular searches, then a web search for each dish
 * whose own page cannot be read (a hold is at most 5); a recipe card is one vision call over up to four photos.
 */
const HOLD_CENTS = { draft: 2, search: 1, newRecipes: 5, identify: 3, fridge: 2, estimate: 1, suggest: 1, card: 3 } as const;

export function holdCents(kind: keyof typeof HOLD_CENTS): number {
  // With the model faked nothing costs money, so nothing is reserved (the rate limits still apply).
  return fakeOn('AI_FAKE') ? 0 : HOLD_CENTS[kind];
}

/**
 * The one check before any paid call: not a member, over the monthly cap, too fast, or the shared pool
 * for households nobody vouched for is used up. 'ok' has also reserved `hold` cents in one step, so a
 * burst of parallel calls cannot all pass. An answer this does not recognise is an error, not a pass.
 */
export async function aiGate(sb: Sb, householdId: string, hold: number): Promise<GateResult> {
  const { data, error } = await sb.rpc('ai_gate', { h: householdId, hold_cents: hold });
  if (error) throw new Error(error.message);
  if (typeof data !== 'string' || !GATE_RESULTS.includes(data)) throw new Error('ai_gate answered something unexpected');
  return data as GateResult;
}

export async function recordUsage(
  sb: Sb,
  householdId: string,
  kind: 'parse' | 'estimate' | 'search' | 'identify' | 'card',
  model: string,
  usage: { inputTokens: number; outputTokens: number; assumed?: boolean },
): Promise<void> {
  let cost: number;
  if (kind === 'search') {
    // Brave bills per request (0.5); Spoonacular's cost is nominal (1: its free plan has a small shared
    // daily quota, so the 50 cent pool for strangers allows about 50 requests a day).
    const spoon = model === 'spoonacular';
    const env = spoon ? process.env.SPOONACULAR_COST_CENTS : process.env.SEARCH_COST_CENTS;
    const configured = Number(env);
    cost = env && Number.isFinite(configured) ? configured : spoon ? 1 : 0.5;
  } else if (model === 'fake') {
    cost = 0;
  } else {
    // `assumed`: the model reported no token counts, so the usage is the output limit at the high rate.
    const p = usage.assumed ? UNKNOWN_MODEL_PRICE : priceFor(model);
    cost = (usage.inputTokens * p.in + usage.outputTokens * p.out) / 1_000_000;
  }
  const { error } = await sb.from('ai_usage').insert({
    household_id: householdId,
    kind,
    model,
    input_tokens: usage.inputTokens,
    output_tokens: usage.outputTokens,
    cost_cents: Math.min(cost, 50), // the table refuses a row over 50 cents; keep the record
  });
  if (error) throw new Error(error.message);
}
