import type { DishGuess, RecipeDraft } from "@/lib/ai/schemas";
import type { FridgeFoods } from "@/lib/plan/fridge";
import type { CardResult } from "@/lib/cards/card";
import { NO_LIKES, type Likes } from "@/lib/domain/likes";
import type { Cuisine } from "@/lib/domain/variety";
import type { FreshEntry } from "@/lib/plan/session";
import type { RecipeOption } from "@/lib/recipes/search/provider";

/** One pool: the recipe sites and Spoonacular, ranked together. */
export interface SearchResult {
  options: RecipeOption[];
  /** The web or Spoonacular has more: "Show more" asks for the next page. */
  more?: boolean;
}

export interface IdentifyResult extends Partial<Omit<SearchResult, "options">> {
  guess: DishGuess;
  options: RecipeOption[];
}

export type Failure = "unauthorized" | "cap" | "source_limit" | "slow" | "busy" | "unreadable" | "other";

/** Which failure an HTTP status means. */
export function failureForStatus(status: number): Failure {
  if (status === 401) return "unauthorized";
  if (status === 402) return "cap";
  if (status === 429) return "source_limit";
  if (status === 422) return "unreadable";
  return "other";
}

/** Where to send someone whose session ended, so they come back to the same page. */
export function loginUrl(path: string): string {
  return `/login?next=${encodeURIComponent(path)}`;
}

export class ApiFailure extends Error {
  constructor(readonly kind: Failure) {
    super(kind);
  }
}

/** The answer to a call that went well; any other is an ApiFailure. */
async function send(url: string, body: unknown): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new ApiFailure("other");
  }
  if (res.ok) return res;
  let kind = failureForStatus(res.status);
  if (kind === "source_limit") {
    // 429 is also the spend guard saying slow down; only Spoonacular's own limit says source_limit.
    const body = (await res.json().catch(() => null)) as { error?: unknown } | null;
    if (body?.error === "slow_down") kind = "slow";
    else if (body?.error === "busy") kind = "busy";
  }
  if (kind === "unauthorized" && typeof window !== "undefined") {
    window.location.assign(loginUrl(window.location.pathname + window.location.search));
  }
  throw new ApiFailure(kind);
}

export const post = async <T>(url: string, body: unknown): Promise<T> => (await (await send(url, body)).json()) as T;

export const searchRecipes = (query: string, page = 0) =>
  post<SearchResult>("/api/recipes/search", page > 0 ? { query, page } : { query });

/** A photo (base64 JPEG) goes in; a guess at the dish and matching recipe cards come out. */
export const identifyDish = (image: string) =>
  post<IdentifyResult>("/api/recipes/identify", { image });

/** A photo of the fridge goes in; the foods in it come out, for the person to check. */
export const seeFridge = (image: string) => post<FridgeFoods>("/api/plan/fridge", { image });

/** What Plan my week asks for. Nothing about people is sent. */
export interface NewRecipesAsk {
  cuisines: Cuisine[];
  want: number;
  /** The links (urlKey) already found or spent in this draft. */
  exclude?: string[];
  /** What the household has. */
  foods?: string[];
  /** How many are for quick nights. */
  quick?: number;
  /** What they picked and left out this week. */
  likes?: Likes;
  /** Some nights have nothing under them, so the one to spare is wanted too. */
  fill?: boolean;
}

const some = <T,>(key: string, list: T[] | undefined): Record<string, T[]> => (list && list.length > 0 ? { [key]: list } : {});

/**
 * Plan my week: new recipes, read from their own pages and turned into dinners on the server. Each is handed to `onEntry`
 * as soon as it is ready (want + 1 at most; may be none). When that answers false, the rest is not waited for. Dinners
 * that came before the line dropped stand; a call that fails with none is an ApiFailure.
 */
export async function newRecipes(ask: NewRecipesAsk, onEntry: (e: FreshEntry) => boolean): Promise<void> {
  const { cuisines, want, exclude, foods, quick = 0, likes = NO_LIKES, fill = false } = ask;
  const res = await send("/api/plan/new-recipes", {
    cuisines, want, stream: true, ...(fill ? { fill } : {}),
    ...some("tastes", likes.tastes), ...some("cravings", likes.cravings), ...some("avoid", likes.avoid),
    ...some("exclude", exclude), ...some("foods", foods), ...(quick > 0 ? { quick } : {}),
  });
  // Any other answer is one with no recipes in it (no search is set up).
  if (!res.headers.get("content-type")?.startsWith("application/x-ndjson") || !res.body) return;
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let held = "";
  let came = 0;
  for (;;) {
    let part: ReadableStreamReadResult<Uint8Array>;
    try {
      part = await reader.read();
    } catch {
      if (came > 0) return;
      throw new ApiFailure("other");
    }
    if (part.done) return;
    held += decoder.decode(part.value, { stream: true });
    const lines = held.split("\n");
    held = lines.pop() ?? "";
    for (const line of lines) {
      came += 1;
      if (onEntry(JSON.parse(line) as FreshEntry)) continue;
      void reader.cancel().catch(() => undefined);
      return;
    }
  }
}

/** Photos of a recipe card or cookbook page (base64 JPEG) go in; the recipe, or which photos to take again, comes out. */
export const readCard = (images: string[]) => post<CardResult>("/api/recipes/card", { images });

export const draftFromOption = (option: RecipeOption) =>
  post<RecipeDraft>("/api/meals/draft", { mode: "option", option });

export const draftFromText = (value: string) => post<RecipeDraft>("/api/meals/draft", { mode: "text", value });

export const MESSAGES: Record<Failure, string> = {
  unauthorized: "Signing you in again…",
  cap: "This month’s recipe help is used up. You can still type the ingredients in.",
  source_limit: "Spoonacular’s daily limit is used up. Big sites still works.",
  slow: "Too many tries just now. Wait a minute and try again.",
  busy: "Lots of people are searching right now. Try again in an hour.",
  unreadable: "We couldn’t read that recipe. Try another one, or paste the ingredients.",
  other: "Something went wrong. Try again.",
};

/** The plain message for a failed call (a pasted link that can't be read has its own wording). */
export function messageFor(e: unknown, pastedLink = false): string {
  const kind = e instanceof ApiFailure ? e.kind : "other";
  if (kind === "unreadable" && pastedLink) {
    return "We couldn’t read that page. Try pasting the recipe text instead.";
  }
  return MESSAGES[kind];
}
