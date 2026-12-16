# Talk to Basket Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A mic on This week and Add a dinner: say (or type) what you want, get 3 to 5 dinner cards fitted to the family, and put one on a night with one tap.

**Architecture:** The browser's own speech recognition turns speech into text; Basket never sees audio. One new route, `POST /api/meals/suggest`, takes the session's asks, reads the family with the user's session and RLS, passes the spend gate, and makes one structured model call. The server drops any favorite id that isn't the household's. Allergy lines are worked out by the existing code (`mealFlags`), never by the model. A new idea's "Put on" opens Add a dinner with that title as its search, so recipes, prices and allergy checks come from the existing path.

**Tech Stack:** Next.js 16 App Router, React 19, strict TS, zod, Vitest + Testing Library, Playwright, Supabase (RLS), AI via `generateStructured`.

**Spec:** `docs/superpowers/specs/2026-12-15-talk-to-basket-design.md`

## Global Constraints

- Never order or spend money; nothing is saved until "Put on" is tapped.
- No secrets in the client; the AI key stays server-side. No audio is recorded, sent or stored.
- Allergy wording never understates a risk: card flags come from `mealFlags`, never from the model's `why`.
- At most 5 asks per session, each at most 500 characters; a 6th ask starts a fresh session holding only itself.
- 3 to 5 cards are asked for; the server keeps at most 5, and only favorites whose id is the household's.
- `AI_FAKE=1` returns fixed ideas; no test makes a real model call.
- Design guard rules apply (`tests/unit/design-guard.test.ts`: spacing steps, `rounded-pill`/`rounded-md`/`rounded-lg`, weights 400/600/700, `shadow-card`).
- Exact copy (typographic apostrophes as in the rest of the app):
  - Gate refused (cap, slow or busy): `Basket can’t suggest more today.`
  - No speech support, or permission refused: `Use the microphone on your keyboard to talk.`
  - Offline: `Ideas need a connection.`
  - First-time note under the mic: `Basket never records your voice. Your browser turns it into text.`
  - No ideas after the guard: `No ideas fit that. Try saying it another way.`
  - Any other failure: `Couldn’t get ideas. Try again.`
  - No open night: `Every night this week has a dinner.`
  - Mic button names: `Talk to Basket`; while listening, `Stop listening`. Card button: `Put on <Day name>` (e.g. `Put on Tuesday`).

## Review Focus

1. The model calls an allergen favorite a perfect fit: its card must still show the allergy line (Task 4 test `shows the allergy line on a favorite the model liked`).
2. The model names the same favorite twice, or repeats a new title in another case: one card each (Task 1 test `drops duplicates`).
3. Every idea is dropped by the guard: the sheet says the "no ideas" line, not an empty box (Task 4 test `says no ideas fit when the guard left none`).
4. Speech starts but permission is refused, or recognition errors: the mic stops listening and shows the keyboard line; never stuck on `Stop listening` (Task 3 test `an error ends listening and reports unsupported`).
5. Tonight already has a dinner: on This week the card puts the favorite on the first open night, not tonight; with no open night there is no Put on button and the no-open-night line shows (Task 4 tests).

---

### Task 1: Asks and ideas guard

**Files:**
- Create: `lib/suggest/ideas.ts`
- Modify: `lib/ai/schemas.ts`
- Test: `tests/unit/suggest-ideas.test.ts`

**Interfaces:**
- Produces:
  - `SuggestBodySchema` = `z.object({ asks: z.array(z.string().trim().min(1).max(500)).min(1).max(5) })`
  - `SuggestAnswerSchema`: `{ ideas: Array<{ kind: 'favorite'; mealId: string; why: string } | { kind: 'new'; title: string; why: string }> }` with `ideas` max 8, `why` max 160 chars, `title` 1 to 120 chars (lenient on input; the guard narrows).
  - `type Idea = { kind: 'favorite'; mealId: string; why: string } | { kind: 'new'; title: string; why: string }`
  - `nextAsks(prev: string[], ask: string): string[]`: trims `ask` and cuts it at 500 characters; returns `prev` unchanged when it is empty after trimming; `[ask]` when `prev.length >= 5`; otherwise `[...prev, ask]`.
  - `cleanIdeas(ideas: Idea[], favoriteIds: ReadonlySet<string>): Idea[]`: drops favorites whose id is not in the set; drops a repeated `mealId`, and a repeated new title (compared trimmed and lower-case); drops a blank title; keeps the order; caps at 5.

- [ ] **Step 1: Write the failing tests**

```ts
describe('nextAsks', () => {
  it('adds, trims and cuts at 500', () => {
    expect(nextAsks([], '  tacos ')).toEqual(['tacos']);
    expect(nextAsks(['a'], 'x'.repeat(600))[1]).toHaveLength(500);
  });
  it('ignores a blank ask', () => expect(nextAsks(['a'], '   ')).toEqual(['a']));
  it('starts fresh on the 6th ask', () => expect(nextAsks(['1', '2', '3', '4', '5'], 'six')).toEqual(['six']));
});
describe('cleanIdeas', () => {
  const fav = (mealId: string) => ({ kind: 'favorite' as const, mealId, why: 'w' });
  const neu = (title: string) => ({ kind: 'new' as const, title, why: 'w' });
  it('drops favorites that are not the household’s', () =>
    expect(cleanIdeas([fav('m1'), fav('evil')], new Set(['m1']))).toEqual([fav('m1')]));
  it('drops duplicates', () =>
    expect(cleanIdeas([fav('m1'), fav('m1'), neu('Fajitas'), neu(' fajitas ')], new Set(['m1']))).toEqual([fav('m1'), neu('Fajitas')]));
  it('caps at 5', () => expect(cleanIdeas(['a', 'b', 'c', 'd', 'e', 'f'].map(neu), new Set())).toHaveLength(5));
});
describe('SuggestBodySchema', () => {
  it('takes 1 to 5 asks of at most 500 characters', () => {
    expect(SuggestBodySchema.safeParse({ asks: ['tacos'] }).success).toBe(true);
    expect(SuggestBodySchema.safeParse({ asks: [] }).success).toBe(false);
    expect(SuggestBodySchema.safeParse({ asks: Array(6).fill('a') }).success).toBe(false);
    expect(SuggestBodySchema.safeParse({ asks: ['x'.repeat(501)] }).success).toBe(false);
  });
});
```

- [ ] **Step 2: Run** `npx vitest run tests/unit/suggest-ideas.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** the Produces list in `lib/suggest/ideas.ts` (the guard and `nextAsks`) and `lib/ai/schemas.ts` (both schemas). `lib/suggest/ideas.ts` has no `server-only` import: the sheet uses `nextAsks`.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Talk to Basket: asks and ideas guard"`

### Task 2: The suggest route

**Files:**
- Create: `lib/suggest/prompt.ts`, `app/api/meals/suggest/route.ts`
- Modify: `lib/ai/fake.ts` (`AiTask` gains `'suggest'`), `lib/ai/usage.ts` (`HOLD_CENTS` gains `suggest: 1`)
- Test: `tests/unit/suggest-route.test.ts` (mock style as in `tests/unit/draft-route.test.ts`)

**Interfaces:**
- Consumes: `SuggestBodySchema`, `SuggestAnswerSchema`, `cleanIdeas` (Task 1); `requireHousehold`, `readJson`, `takeGate`, `isResponse` (`lib/api/household-context.ts`); `holdCents`, `recordUsage` (`lib/ai/usage.ts`); `generateStructured` (`lib/ai/provider.ts`); `listPeople`, `listFavorites`, `getOrCreateWeek`, `listWeekMeals`, `getMeals`, `weekStartFor`.
- Produces:
  - `suggestPrompt(o: { asks: string[]; people: Person[]; favorites: { id: string; name: string }[]; planned: string[]; budgetDollars: number }): { system: string; prompt: string }`. Each favorite is one prompt line in the form `- [<id>] <name>`; the fake reads ids by this form. The system text says: suggest 3 to 5 family dinners for the newest ask, read with the earlier asks; favorites first, by id; new ideas are dish titles only; every allergy and won't-eat listed must be avoided; `why` is one short line.
  - `POST /api/meals/suggest` → `200 { ideas: Idea[] }`; `400 { error: 'bad_request' }`; gate refusals exactly as `gateResponse` (402 `cap_reached`, 429 `slow_down` or `busy`); `502 { error: 'suggest_failed' }` on any model or read failure.
- Order inside the route, as in `app/api/meals/draft/route.ts`: validate the body before the gate; `takeGate(ctx, holdCents('suggest'))`; read people, favorites and this week's planned meal names in parallel; one `generateStructured({ task: 'suggest', ... })`; `cleanIdeas` with the favorites' ids. Every reported usage is recorded in `finally` as `recordUsage(sb, household.id, 'parse', u.model, u)`. Logs carry only an error's message, never the asks.
- Fake (`fakeGenerate` case `'suggest'`): the first two favorite ids found in the prompt, then `{ kind: 'new', title: 'Sheet-pan chicken fajitas', why: 'Quick, and the kids can build their own.' }`; favorites' `why` is `'A family favorite that fits.'`.

- [ ] **Step 1: Write the failing tests** (names and the assertions that matter):
  - `400 on a bad body, without taking the gate`: `{ asks: [] }` and `{ asks: ['x'.repeat(501)] }` → 400; `aiGate` not called.
  - `the gate's refusal is answered as is, with no model call`: gate `'cap'` → 402 `{ error: 'cap_reached' }`; `generateStructured` not called.
  - `drops favorites that are not the household’s`: the model returns a known id and `'not-ours'`; the response holds only the known one.
  - `records the model call, also when its answer was unreadable`: `recordUsage` called with `'parse'` once in both cases; the unreadable case → 502 `suggest_failed`.
  - `the prompt lists every allergy and won't-eat, and each favorite as "- [id] name"`: call `suggestPrompt` directly and check the substrings.
  - `with AI_FAKE=1 it answers two favorites and one new idea`: real `generateStructured`, 3 ideas.
- [ ] **Step 2: Run** `npx vitest run tests/unit/suggest-route.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the Produces list. Set `export const maxDuration = 30`.
- [ ] **Step 4: Run** the same command, then `npx vitest run tests/unit/usage.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Talk to Basket: suggest route"`

### Task 3: Listening

**Files:**
- Create: `lib/suggest/listen.ts`
- Test: `tests/unit/suggest-listen.test.ts`

**Interfaces:**
- Produces:
  - `speechSupported(w: Window = window): boolean`: true when `w.SpeechRecognition` or `w.webkitSpeechRecognition` is a constructor.
  - `listen(o: { onText: (text: string) => void; onEnd: (why: 'done' | 'unsupported') => void; lang?: string }, w: Window = window): () => void`: starts one recognition with `interimResults = true`, `continuous = false`, `lang = o.lang ?? navigator.language`. `onText` gets the whole transcript so far, interim included. A pause ends it the browser's own way, and `onEnd('done')` follows. Any `error` event, or a throw from `start()`, ends it with `onEnd('unsupported')`. `onEnd` is called exactly once. The returned function stops it.

- [ ] **Step 1: Write the failing tests** with a fake recognition class put on a fake window (`{ webkitSpeechRecognition: Fake }`):
  - `is unsupported with neither constructor`.
  - `passes interim and final text, then ends done`: the fake fires two `result` events, then `end`; `onText` last got the joined text; `onEnd` called once with `'done'`.
  - `an error ends listening and reports unsupported`: the fake fires `error` (`{ error: 'not-allowed' }`) then `end`; `onEnd` called once with `'unsupported'`.
  - `stop() stops the recognition`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/suggest-listen.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement**. No audio leaves the browser API; nothing is stored.
- [ ] **Step 4: Run** it. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Talk to Basket: listening"`

### Task 4: The talk sheet and idea cards

**Files:**
- Create: `components/suggest/api.ts`, `components/suggest/TalkSheet.tsx`, `components/suggest/IdeaCard.tsx`
- Test: `tests/unit/talk-sheet.test.tsx`

**Interfaces:**
- Consumes: `nextAsks`, `Idea` (Task 1); `speechSupported`, `listen` (Task 3); `mealFlags`, `FlagLines`; `getMeals` and `toMeal` (`lib/db/queries/meals.ts`), as `components/FavoritesBrowser.tsx` does for its flags; `Photo`, `Sheet`, `TextAreaField`, `Button`, `dayName`.
- Produces:
  - `suggestMeals(asks: string[]): Promise<{ ideas: Idea[] }>` in `components/suggest/api.ts`. It POSTs to `/api/meals/suggest` and throws `ApiFailure` the way `components/add-meal/api.ts` `post` does.
  - `TalkSheet(props: { household: Household; people: Person[]; night: Day | null; onPutFavorite: (mealId: string, night: Day) => Promise<void>; onClose: () => void })`.
  - The sheet holds `asks` in state only (gone when it closes). It has:
    - a mic button (`Talk to Basket` / `Stop listening`);
    - the text box, which shows the words as they come and can be edited;
    - an `Ask` button that sends `nextAsks(asks, text)` and clears the box;
    - the first-time note (local storage key `bk-talk-note-seen`, read and written in try/catch);
    - the cards.
  - When `navigator.onLine === false`, the sheet shows the offline line and sends nothing. Gate refusals (`cap`, `slow`, `busy`) show the refused line; any other failure shows the failure line.
  - A new idea's `Put on` is a link: `/week/add?day=<night>&slot=dinner&q=<title, URL-encoded>`. A favorite's `Put on` calls `onPutFavorite`.

- [ ] **Step 1: Write the failing tests** (`suggestMeals`, `getMeals` and the speech helpers mocked):
  - `shows the allergy line on a favorite the model liked`: favorite meal with peanuts, a person allergic to peanuts → the card has the same allergy text `FlagLines` shows for that meal elsewhere.
  - `says no ideas fit when the guard left none` → `No ideas fit that. Try saying it another way.`
  - `a refused gate shows its line` (`ApiFailure('cap')`) → `Basket can’t suggest more today.`
  - `offline sends nothing` → `Ideas need a connection.`; `suggestMeals` not called.
  - `no speech support: the mic focuses the text box and says to use the keyboard mic`.
  - `the button names the night, and a new idea links to Add a dinner with its title` → `Put on Tuesday`; href `/week/add?day=tue&slot=dinner&q=Sheet-pan%20chicken%20fajitas`.
  - `no open night: no Put on button, and the no-open-night line`.
  - `a sixth ask starts fresh`: the sixth call's `asks` is `['six']`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/talk-sheet.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement**. Cards follow the Pantry shelf look: `rounded-md bg-surface shadow-card`, a photo for favorites, the `why` line in `text-small text-ink-soft`, flags under it, and `Put on` as a `mainAction` pill.
- [ ] **Step 4: Run** it plus `npx vitest run tests/unit/design-guard.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Talk to Basket: talk sheet and idea cards"`

### Task 5: The mic on both screens, end to end

**Files:**
- Modify: `components/WeekScreen.tsx`, `components/add-meal/AddMealScreen.tsx`
- Create: `e2e/talk.spec.ts`

**Interfaces:**
- Consumes: `TalkSheet` (Task 4); `openNights` (`lib/plan/inputs.ts`); `setWeekMeal`, `getOrCreateWeek`; WeekScreen's `reload`; AddMealScreen's `putOnDay(mealId)`.
- Wiring:
  - **This week:** a ghost icon button `Talk to Basket` (lucide `Mic`) beside `Repeat` in the `ScreenHeader` action. The night is the first of `openNights(...)` (already computed for `openCount`), or `null`. `onPutFavorite` writes with `setWeekMeal` on the household's first slot, then calls `reload()` and closes the sheet.
  - **Add a dinner:** the same button in its `ScreenHeader`. The night is the screen's `day`, and `onPutFavorite` is `putOnDay`.

- [ ] **Step 1: Write the failing e2e** (`AI_FAKE` and `RECIPE_SEARCH_FAKE` are on in local e2e; fake speech is put on with `page.addInitScript`, a `webkitSpeechRecognition` class that on `start()` fires one final result `something quick with chicken` and then `end`):
  - `type an ask, see cards, and Put on Tuesday puts a favorite on Tuesday`. Seed two favorites, with Tuesday the first open night (pin today with `pinToday` from `e2e/helpers/clock.ts`). Open the sheet, type, ask → three cards → `Put on Tuesday` on the first favorite → `day-row-tue` shows its name.
  - `talking fills the box` → the box holds `something quick with chicken`.
  - `a refused gate shows its line`: `page.route('**/api/meals/suggest', 402 cap_reached)` → the refused line.
  - `no mic support shows the keyboard line`: the init script deletes both constructors.
  - `a new idea opens Add a dinner searching its title` → the URL has `q=Sheet-pan` and result cards show.
- [ ] **Step 2: Run** `flock /tmp/basket-e2e.lock scripts/e2e-local.sh e2e/talk.spec.ts --project=pixel-7 --project=iphone-17`. Expected: FAIL.
- [ ] **Step 3: Implement** the wiring.
- [ ] **Step 4: Run** the same command, then `e2e/layout.spec.ts`, `e2e/wide.spec.ts` and `e2e/week.spec.ts` on both phones. Expected: PASS, apart from the known flakes listed in the ledger (`week.spec` two-phones test).
- [ ] **Step 5: Commit** `git commit -m "Talk to Basket: mic on This week and Add a dinner"`

## Closing checks

- `npx tsc --noEmit -p .` and `npx eslint app components lib tests e2e --quiet` print nothing.
- `npx vitest run` passes in full.
- Screenshots on both phones (light and dark): the sheet with three cards, and the keyboard line. These are fixture data only.
