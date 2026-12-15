# This week and the meal editor, fully usable offline

Design for approval. Nothing here is built yet. Written against branch family-g (0.9.0 prep reminders, unreleased) with live main at 0.8.2. Owner decisions of Dec 14 are folded in.

## What you get

- **This week opens and works with no signal**, on either phone: at the store, in the car, in a basement.
- **Every change you make offline is kept on the phone and sent when the signal comes back.** A line shows "Waiting to send · 3 changes" until they have gone.
- **Both phones catch up.** If you and the other phone changed the same night or the same part of a meal, the last change to arrive wins, both phones get one line saying so, and there is an Undo.
- **Every screen is saved the first time you open the app**, not only the list after you have visited it. This also fixes the known bug where the list said "saved" before its files were.
- **Four things stay online-only**, each with a plain line saying so: Plan my week, recipe import and search, photos, and carts.

## Decided (Dec 14)

1. **Move and swap a dinner between nights: yes.** New Move button on a dinner; moving onto a taken night swaps the two. Works offline from the start.
2. **Edit a saved meal's name and ingredients: yes.** New Edit row on the meal sheet. Works offline.
3. **Night off: yes, as its own night state.** It means no cooking at home: the family eats out. It is not Busy night or No school. A night off has no dinner, adds no groceries, and Plan my week leaves it empty. It works offline and follows the same newest-wins rule, notice and Undo as any other night change. Like Busy night, it can be **this week** or **every week** ("Friday is always eating out"); Plan my week skips every-week nights out on its own. (Decided Dec 14, 20:40 PT.)

## Approaches considered

### 1. Copy the list's approach screen by screen
Keep each screen's last data in the phone's simple storage (localStorage), as the list does, and give each screen its own send-later queue.

- For: the least new code; the pattern is proven on the list.
- Against: that storage is small (about 5 MB, less on iPhone) and fails silently when full. All meals with their steps and blurred previews could reach 1 to 2 MB beside the list's own copy. A separate queue per screen also cannot keep order between "create this meal" and "put it on Tuesday".

### 2. One phone copy and one queue for the week and meals (recommended)
One "phone copy" of the week, the meals and the people, in the phone's larger database (IndexedDB). One queue of changes. The screen always shows the phone copy with the waiting changes laid on top. The queue's send-retry-give-up logic is the list's, reused, not rewritten.

- For: room to spare; one place to wipe on sign-out; changes go out in the order they were made; one conflict rule for everything; the list is left exactly as it is.
- Against: more to build than 1 (a small storage wrapper, about 150 lines). The larger database is not instant to read, so the first paint offline takes a moment longer than the list's.

### 3. A sync library (PowerSync, Replicache, ElectricSQL or similar)
Hand all of it to a product built for this.

- For: handles every edge case, including ones a family of two phones will never meet.
- Against: a new paid service or a new server to run, a second copy of the access rules to keep right, a large dependency in a public repo, and weeks of migration. Far too much for two phones and one week of dinners. **I advise against it.**

Also looked at and set aside: Next.js 16.4 has an experimental `useOffline` setting. It only keeps server requests waiting until the signal returns. Basket's data is read by the phone straight from Supabase, so it would not help, and with it on, a tap on a tab while offline would wait forever instead of opening the saved page. Leave it off.

**Recommendation: approach 2, built in five stages that can each ship alone.** Stage 0 (the first-install fix) is worth shipping even if nothing else is.

## What is kept on the phone, and how big it is

| Kept | What | Size |
|---|---|---|
| The app itself | All five screens (This week, List, Cook, Favorites, Add a dinner) and every script and style file of the current version | 51 files, 2.3 MB (measured on this build), plus about 0.3 MB of pages |
| The household | One row: budget, week start, dinner time, store | under 1 KB |
| Who's eating | Each person with their allergies and won't-eats | about 1 KB |
| This week and next week | The two week rows, their dinners, leftovers nights, busy nights, no-school days, prep ticks | about 6 KB |
| Every saved meal | Name, ingredients, steps, prep-ahead list, facts, favorite and regular marks, the small blurred photo preview (never the photo) | about 6 KB each. 150 meals is about 1 MB. |
| Breakfasts and lunchboxes | The usual picks | about 5 KB |
| The waiting changes | Usually a few hundred bytes each. A steps edit can be 30 KB. | under 100 KB |
| Notices | The "other phone changed this" lines not yet dismissed | under 5 KB |

Total: about 4 MB with 150 meals. Phones allow hundreds.

- "Next week" is kept so the app still opens on the first morning of a new week with no signal. The app shows only the current week today, so next week's copy is nearly empty.
- **Photos are not kept.** Offline, a dinner shows its soft blurred preview unless the phone happens to still have the photo.
- **Allergies are kept with the meals, always from the same moment.** The week is never shown offline without the people who eat it, so allergy lines can never silently go missing. If the people cannot be read, the week shows "Connect to load this week" instead. When the copy is older than an hour, the week says when it was last updated, so a parent knows an allergy added on the other phone may not be there yet.

## What every action does offline, and who wins

"Last wins" means: the change that reaches the server last is the one that stays. Both phones are told when that replaced something the other phone did.

### This week

| Action | Offline | If both phones changed it |
|---|---|---|
| Add a favorite to a night (from the night's + row, or Favorites) | Works | Last wins **for that night**. Notice and Undo. |
| Take a dinner off a night | Works (today: disabled) | Last wins for that night. If the other phone had put a different dinner there meanwhile, yours still wins, the notice names theirs, and Undo puts it back. |
| Move a dinner to another night (new) | Works | Each of the two nights follows last wins. Notice and Undo. |
| Swap two nights (new: Move onto a taken night) | Works | Same. |
| Save as favorite / remove from favorites | Works | Last wins for the favorite mark only. No notice: the mark shows the result. |
| "A regular" switch | Works | Same as favorite. |
| Tick a prep step Done, or untick | Works (today: disabled) | Per step. Two phones ticking different steps both count. Same step: last wins. No notice. |
| Night off (new): mark a night as eating out, or clear it | Works | Part of the night: last wins for the whole night (dinner or night off). Notice and Undo. Marking a night off takes its dinner off; adding a dinner to a night off clears the mark. |
| Busy night (this week or every week) | Works (today: disabled) | Per night. Last wins. No notice. |
| No school day | Works (today: disabled) | Per day. Last wins. No notice. |
| Leave an ingredient out, or swap it, for one person | Works | Last wins for that meal's per-person list. Notice and Undo. A swap to a food someone is allergic to is refused on the spot from the phone's copy, and checked again by the server when sent. |
| Change a meal's facts (time, method, make-ahead) | Works | Last wins for the facts. Notice and Undo. |
| "How did dinner go?" answer, skip, or change | Works (today: disabled) | Per dinner. An answer is never replaced by a skip (the database already ensures it). Otherwise last wins. No notice. |
| Cook double, set / move / remove a leftovers night, back to usual amount | **Online-only**, as today, with today's line | The database checks these as you tap; sending them blind later could quietly un-double a dinner. |
| Repeat last week | **Online-only**: "Connect to copy last week." | It replaces the whole week, so it is never sent blind. |
| Plan my week, and the Undo of a plan | **Online-only**: "Plan my week needs a connection." | |
| Change photo | **Online-only**: "Photos need a connection." | |
| Use it up, Store sales, Who's eating, breakfast and lunchbox editing | **Online-only**, as today | Outside this design. |

### Meal editor

| Action | Offline | If both phones changed it |
|---|---|---|
| Type a new dinner by hand and add it to a night | Works. The meal is created on the phone and sent later. | A new meal cannot conflict. The night follows the night rule. |
| Edit a saved meal's name (new) | Works | Last wins for the name. Notice and Undo. |
| Edit a saved meal's ingredients (new) | Works | Last wins for the whole ingredient list. Notice and Undo. |
| Add or change steps | Works (today: disabled, "keep this open") | Last wins for the steps. Notice and Undo. |
| Edit the prep-ahead list | Works (today: disabled) | Last wins for the list. Notice and Undo. |
| Find a recipe, paste a link, Find my dish from a photo | **Online-only**: "Finding recipes needs a connection. You can type one yourself." | |
| Photo for the new meal | **Online-only**; the meal is saved without it. | |

**One refinement to "last wins per meal": I recommend last wins per *part* of a meal** (name, ingredients, steps, prep-ahead list, facts, favorite, regular, per-person changes). If Dad marks a meal a favorite while Mom fixes its steps, both are kept and nobody is told anything. A notice appears only when both phones changed the same part. Whole-meal last-wins would throw away one of those two changes for no reason. Say so if you want it strictly per meal.

### Two-phone scenarios

1. **Same night, both add.** Dad, offline at work, puts Tacos on Wednesday. Mom, at home, puts Curry on Wednesday. Dad's phone reconnects at 5 pm. Wednesday becomes Tacos on both phones. Dad sees: "The other phone put Curry on Wednesday while you were offline. Yours was kept. Undo". Mom sees: "The other phone changed Wednesday to Tacos. Undo".
2. **Both offline.** Both change Thursday with no signal. Whoever reconnects first sends theirs with no notice. The second to reconnect wins and gets the notice; the first gets the "other phone changed Thursday" line.
3. **Take off against replace.** Mom takes Friday's Pizza off, offline. Dad meanwhile changes Friday to Soup. Mom reconnects: Friday is empty. Mom sees: "The other phone had put Soup on Friday. You took Friday off. Undo". Undo puts Soup back.
4. **Move against add.** Dad, offline, moves Tacos from Tuesday to Thursday. Mom adds Salad to Thursday. Dad reconnects: Thursday is Tacos, Tuesday is empty, and the notice offers to put Salad back on Thursday.
5. **Different parts of one meal.** Dad favorites Chili offline. Mom edits Chili's steps. Both are kept. No notice.
6. **Same part of one meal.** Both edit Chili's ingredients. The later one to arrive stays. Notice on both phones, Undo on both.
7. **Prep ticks.** Mom ticks "Thaw chicken" at home. Dad, offline, ticks "Soak beans". Both are done when Dad reconnects.
8. **Night off against a dinner.** Mom, offline, marks Saturday as a night off. Dad puts Pizza on Saturday. Mom reconnects: Saturday is a night off, Pizza is gone from it and from the list, and Mom's notice offers to put Pizza back.
9. **A dinner changed under a meal edit.** Dad takes Wednesday's Chili off. Mom, offline, edits Chili's steps. Both hold: the night and the meal are separate things. The steps are saved on the meal.
10. **Allergy added while the other phone is offline.** Mom adds "sesame" for the 4-year-old. Dad, offline, swaps tahini into a dinner for him. Dad's phone allows it (its copy is older). When it is sent, the server refuses it. Dad sees: "That swap wasn't saved: it matches an allergy." The dinner is unchanged.
11. **Signed out with changes waiting.** See "Signing out".

## How Undo works

- **After any change** (online or offline) a line appears for about 8 seconds: "Took Pizza off Friday. Undo". Undo is itself a change: if the first one has not been sent yet, the two cancel out and nothing is sent; if it has, the reverse is sent.
- **On a notice**, Undo puts back what the other phone had: the dinner they chose, or their version of the steps. The notice stays until you tap Undo or dismiss it, and survives closing the app. Notices older than a day are dropped.
- Undo restores the whole night as it was (the dinner, a doubled amount, prep ticks), not only the dinner's name.
- Undo never asks the server anything first. It works with no signal and joins the queue like any change.
- An Undo can itself be undone by the other phone. There is no "undo war" guard; with two people who can talk to each other it is not worth the complexity.

## The first-install fix

**Today:** the list is saved only after you visit it, and it can say "saved" when the page is kept but its scripts are not. Opening it later with no signal then shows a page that never comes alive.

**After:**
- The first time the app opens with a signal, on any screen, it saves all five screens and every file they need.
- It says "saved" only when every one of those files is really on the phone. If one fails, it tries again shortly, and again the next time the app is opened.
- Old files are removed only after the new version's files are all in, so an update can never leave the phone with half an app.
- On iPhone, the saved pages also open on weak signal after 4 seconds. The audit suspects that today only Android does this; it could not be checked without a device.

## Realtime and the queue: which wins on screen

- The screen always shows **what the server last said, with your waiting changes laid on top**. A live update from the other phone replaces only the first layer. Your unsent change never flickers away.
- When the signal returns the order is fixed: **send the waiting changes first, then fetch the fresh week.** Never the other way round.
- Changes are sent in the order you made them, one at a time. A new meal always goes before the night that uses it.
- Several changes to the same thing collapse into one before sending (three moves of one dinner become one; favorite on then off becomes nothing). The count in "Waiting to send" is what will really be sent.
- If the server refuses one change (for example the meal no longer exists), that one is dropped, the screen goes back to what the server has, and a line says which change was not saved. The ones behind it still go.
- If the signal drops halfway, what was sent stays sent; the rest wait.
- A change still unsent after 7 days is dropped with a line saying so.

## Signing out

- Signing out wipes the phone copy, the waiting changes, the notices and all saved screens, as it already wipes the list.
- **If changes are still waiting**, the app first tries to send them (3 seconds at most). If some remain: "3 changes haven't been sent. Sign out and lose them?" with **Stay signed in** as the main button.
- If a different person signs in on the phone, or the sign-in has expired, the copy is wiped before anything is shown. A saved screen is only ever shown to the person it was saved for.
- The copy on the phone is not encrypted, the same as the list's copy today. Anyone who can unlock the phone and open Basket can already see it.

## What you see

Offline, at the top of This week:

```
This week                                   Repeat
Dec 14 – 20 · feeds about 4            Who's eating ›
┌──────────────────────────────────────────────────┐
│ You're offline. Changes are kept here.           │
│ Last updated today, 3:40 pm                      │
└──────────────────────────────────────────────────┘
```

After a change, offline:

```
┌──────────────────────────────────────────────────┐
│ Took Pizza off Friday.                      Undo │
└──────────────────────────────────────────────────┘
  Waiting to send · 3 changes
```

Tap "Waiting to send" to see them:

```
Waiting to send
  Took Pizza off Friday                         Undo
  Tacos moved to Thursday                       Undo
  Chili: steps changed                          Undo
These go out when you're back online.
```

Back online:

```
  Sending 3 changes…
  All changes saved.                 (gone after 2 s)
```

When the other phone changed the same thing:

```
┌──────────────────────────────────────────────────┐
│ The other phone put Curry on Wednesday while     │
│ you were offline. Yours (Tacos) was kept.        │
│                                    Undo      ✕   │
└──────────────────────────────────────────────────┘
```

On the other phone:

```
┌──────────────────────────────────────────────────┐
│ The other phone changed Wednesday to Tacos.      │
│                                    Undo      ✕   │
└──────────────────────────────────────────────────┘
```

A refused change:

```
┌──────────────────────────────────────────────────┐
│ One change wasn't saved: Chili's steps. The meal │
│ changed on the other phone.                  ✕   │
└──────────────────────────────────────────────────┘
```

A night off on This week (no photo, no + row, no groceries):

```
  Sat   Night off · eating out                   ›
```

Online-only things, offline:

```
  [ Plan my week ]   greyed
  Plan my week needs a connection.

  Change photo       greyed
  Photos need a connection.
```

Signing out with changes waiting:

```
3 changes haven't been sent.
Sign out and lose them?

  [ Stay signed in ]
    Sign out anyway
```

The saved mark, first install (Household screen, small):

```
  Saved for offline · all screens
  or
  Saving for offline… 38 of 51
```

## Risks

1. **A stale allergy list offline.** The phone can only know the allergies it last fetched. Covered by: people and meals always saved together; the "Last updated" line; the server re-checking every swap when it is sent. Not covered: a dinner planned offline that contains a newly added allergen shows no flag until the phone reconnects. This is the one risk I would tell the family about.
2. **A swap of two nights is not one step in the database today.** Done as two writes it can, if the signal drops between them, leave one dinner on two nights. That fails safe (no dinner is lost) and the next send repairs it. Doing it as one database function removes the risk; the build order includes it.
3. **The phone's storage can be cleared by the phone itself** (iPhone does this to web apps not opened for weeks, or when space is short). The waiting changes would go with it. The 7-day rule and the "Waiting to send" line keep this visible; nothing can prevent it.
4. **Two tabs or the installed app plus a browser tab** could both send the queue. Every change is written so that sending it twice gives the same result.
5. **"Last to arrive wins" is not "last made wins".** A change made at 10 am offline and sent at 5 pm beats one made online at noon. That is what the notice and Undo are for. Using phone clocks to decide would be worse: phone clocks are not reliable.
6. **More data on the phone.** Children's allergies and the family's meals are stored unencrypted on each phone. Same class as today's list copy, but more of it. Sign-out wipes it.
7. **The first-install fix touches the service worker**, the part that has caused the hardest test flakes. It ships alone, first, with its own tests, so any trouble is isolated.
8. **Scope.** Move, swap, Night off and Edit meal are new features riding along with offline; you said yes to all three. They sit in stages 3 and 4b so the offline core (stages 0 to 2) ships first.

## Staged build order

Each stage ships on its own and is safe to stop after.

| Stage | What the family gets | Rough size |
|---|---|---|
| 0 | Every screen saved on first open; "saved" is true | Small |
| 1 | This week and Favorites open offline, read-only, with allergy lines | Medium |
| 2 | Offline changes: take off, add a favorite, favorite, regular, prep Done, busy night, no school. "Waiting to send". Undo line. Sign-out prompt. | Large |
| 3 | Move and swap. Night off. The "other phone changed this" notice with Undo, on both phones. | Medium |
| 4a | Meal editor offline: type a new dinner, steps, prep-ahead list, facts, per-person changes | Medium |
| 4b | New: Edit a saved meal's name and ingredients | Medium |
| 5 | "How did dinner go?" offline; polish | Small |

---

# For the builder

Paths are relative to the repo root. "New" marks a file that does not exist yet. Read `node_modules/next/dist/docs/01-app/02-guides/offline-support.md` and `progressive-web-apps.md` first; do **not** enable `experimental.useOffline` (see "Approaches").

## Facts this design rests on (checked in the code)

- `lib/list/offline.ts`: `flushQueue` is single-flight per household, re-reads the queue after every send, drops on refusal (`isRefusal`), counts and gives up (`recordFailure`), and already takes `apply`, `onDrop`, `applyBatch`. `mergePatch` merges in place. The store is `lib/drafts.ts` (localStorage; `saveDraft` swallows a failed write; `loadDraft` deletes anything older than 7 days).
- `components/useWeekData.ts`: `loadOnce` reads people, week, previous week, busy days, week meals, basics, meals, photos; `subscribeHousehold` refetches on any change, on `online`, and on return to foreground. No cache.
- Writes on This week today: `setWeekMeal`, `copyWeek`, `cookDouble`, `moveLeftover`, `removeLeftover`, `usualAmount` (`lib/db/queries/weeks.ts`); `updateMeal`, `setMealFacts`, `setPersonChanges`, `setMealPhoto`, `setMealSteps`, `setMealPrep`, `saveMeal` (`lib/db/queries/meals.ts`); `markPrep` (`lib/db/queries/reminders.ts`, RPC `prep_mark`, already idempotent per step); `setBusyChoice` (`lib/db/queries/busy.ts`); `setDayOff` (`lib/db/queries/basics.ts`); `saveVerdict`, `skipVerdict` (`lib/db/queries/verdicts.ts`); `removeWeekMeals` (`components/plan/AddedLine.tsx:51`).
- No `updateMeal` call writes `name` or `ingredients` today (only `is_regular`, `is_favorite`, `photo_width`). There is no move or swap of a cooked night; `moveLeftover` moves a leftovers row by updating `day` on its id.
- `week_meals` is unique on `(week_id, day, slot)`; `setWeekMeal` upserts on it, so the row id survives a replace. `prep_done`, `servings_override` and `leftover_of` hang off the row id. `meals` and `week_meals` have no `updated_at`.
- `public/sw.js`: precache `ok` is only "the page is in the cache" (lines 85-91, asset saves swallow errors); the asset list comes from `performance.getEntriesByType("resource")` in `components/useOfflineShell.ts:28-32`; only `/list` and `/cook` are `savedPage`s (`public/sw-nav.js`); other navigations offline redirect to `/list`; `trimStatic` keeps the newest 150 static files regardless of which page needs them.
- `lib/signout.ts`: `clearDeviceData` removes keys matching `OWN_KEYS`, deletes cache `basket-offline-v1`; `signOutAndLeave` has a 3 s `beforeSignOut` cap.
- `.next/static` in this checkout: 51 files, 2.3 MB. No `next/dynamic` or lazy chunks in `components/` or `app/`.

## Stage 0: first install

Files: `public/sw.js`, `public/sw-nav.js`, `public/sw-trim.js`, `components/useOfflineShell.ts`, `components/RegisterServiceWorker.tsx`, `components/cook/goWeek.ts`, `components/BottomNav.tsx`.

1. `sw-nav.js` `savedPage`: accept `/week`, `/list`, `/cook`, `/favorites`, `/week/add`. Match on pathname only (ignore the query: `/week/add?day=…&slot=…`).
2. New message `{ type: "precache-all", pages, user }`, sent by `RegisterServiceWorker` after `navigator.serviceWorker.ready` on every signed-in screen (it is mounted in `app/(app)/layout.tsx`). Keep the existing `precache` message working for one release.
3. In the worker, per page: fetch the document (`credentials: "same-origin"`, skip when `redirected`), read its text, collect every `/_next/static/…` path with a regex over the HTML (script `src`, link `href`, and the chunk paths inside the inline flight data), fetch each CSS file and collect its `url(/_next/static/media/…)` paths. This does not depend on the resource-timing buffer (audit P2-M2). New pure function `assetsIn(html, css[])` in `sw-nav.js`, unit-tested.
4. Save assets first, the page last, and write a small record `/__offline/<page>.json` = `{ assets: [...] }` into the cache.
5. Reply `{ type: "precached", ok, pages: { "/week": { ok, asked, kept } … } }` where `ok` is true only when the page **and every asset in its record** is in the cache. `isKeptMessage` (`useOfflineShell.ts`) reads the new shape. Do not swallow asset errors: count them.
6. `useOfflineShell`: on `ok: false`, ask again with `retryWithBackoff` (`lib/list/single-flight.ts`), and on `visibilitychange` / `online`. Expose `{ saved, kept, asked }` for the "38 of 51" line. `ListScreen` and `CookScreen` keep their `data-offline-ready` attribute, now set from the all-pages answer.
7. `sw-trim.js` `trimStatic(cache, max, keep)`: never delete a path listed in any `/__offline/*.json`. Delete an old build's files only after every page's record for the new build is complete.
8. iPhone (audit P2-L3): stamp `x-basket-saved-for` from the `user` in the message when `cookieStore` is missing, and let `savedForUser` accept a copy whose owner equals the last `user` the page posted (keep it in a worker variable and in the cache record).
9. Fetch handler: an offline navigation to a saved page serves that page's own copy (for its owner); any other path falls back to `/week` if saved, else `/list`. Remove the `/cook`-only special case once covered by the general one; keep "the network's answer for `/cook` is never cached" if the cook tests rely on it.
10. Soft navigation offline: a tab tap makes an RSC request (`RSC: 1`) that fails with no signal. I expect Next then falls back to a full navigation, which the worker would serve, but I did not verify that on 16.4. Do not rely on it: in `BottomNav.tsx` and `goWeek.ts`, when `navigator.onLine === false`, navigate with `location.assign` (as `goWeek` already does).

Tests:
- Unit (`tests/unit/sw-nav.test.ts`, `sw-trim.test.ts`, `offline-shell-message.test.ts`): `assetsIn` on a real built `/week` HTML fixture; the reply is `ok: false` with counts when one asset fetch fails; `trimStatic` keeps recorded assets; `savedPage` ignores the query.
- e2e (new `e2e/offline-install.spec.ts`, iPhone and Pixel projects): fresh household, open `/week` once, wait for `navigator.serviceWorker.ready` **before any other navigation** (see `fable-flake-review.md`, recommendation 3), wait for the all-saved mark, go offline, hard-reload `/week`, then open List, Favorites, Add and Cook from the tab bar: each must hydrate (a button responds).
- e2e: abort one static file during precache: the mark never says saved; un-abort: it does within the retry.
- Count first-attempt failures over 5 CI runs, not run colour.

## Stage 1: the phone copy, read-only

New files:
- `lib/offline/store.ts`: a thin IndexedDB wrapper behind an interface `PhoneStore { get, put, delete, clear }` with an in-memory implementation for unit tests (no new dependency). Database `basket-phone`, object stores `snapshot` (one record per household), `meals` (by id), `meta`. Every call catches and returns null/false; never throws into a screen.
- `lib/offline/snapshot.ts`: `Snapshot = { userId, householdId, savedAt, household, people, weeks: Week[], weekMeals: WeekMeal[], basics, busyEvery }`, `saveSnapshot`, `readSnapshot(userId, householdId)` (wipes and returns null when `userId` differs), `toWeekData(snapshot, weekStart): WeekData | null` (null when people are missing).

Changed:
- `lib/db/queries/meals.ts`: new `listAllMeals(sb, householdId)` (every meal row, no photos).
- `lib/db/queries/weeks.ts`: nothing new; call `getOrCreateWeek` for next week's start too (helper `nextWeekStart` beside `previousWeekStart` in `lib/week/format.ts`).
- `components/useWeekData.ts` `loadOnce`: after a good load, `saveSnapshot` (people, week rows and week meals in one put) and upsert the meal rows; fetch `listAllMeals` at most once per session and again when the `meals` subscription fires. On a failed load or `navigator.onLine === false`: `readSnapshot` → `setData(toWeekData(...))`, expose `stale: savedAt`. Photos: `mealPhotoSrcs` is skipped offline; tiles fall back to `photo_preview`.
- `components/WeekScreen.tsx`: the offline strip with "Last updated"; `ErrorBanner` only when there is no copy either.
- `components/FavoritesBrowser.tsx`: offline, list from the `meals` store with `filterFavorites` (`lib/db/queries/meals.ts:391`, already pure).
- `components/MealSheet.tsx`: `listVerdicts` failure already leaves the line out; no change. Write buttons stay as today in this stage.
- `lib/signout.ts`: `clearDeviceData` also runs `indexedDB.deleteDatabase("basket-phone")`; add `WEEK_KEY_PATTERN` (`/^(week-queue:|week-notices:)/`, exported from `lib/offline/queue.ts` in stage 2) to `OWN_KEYS`.

Tests:
- Unit: snapshot round trip; `readSnapshot` wipes on another user; `toWeekData` returns null without people (**allergy lines can never be missing silently**); `clearDeviceData` deletes the database (inject `indexedDB` in `Deps`).
- Unit (`tests/unit/` week data): a failed load with a copy shows the copy and `stale`; with none shows the error.
- e2e: open `/week` online with a flagged dinner, go offline, reload: the dinner, its allergy line and "Last updated" show; sign out, go offline, open: nothing of the old household is readable (check IndexedDB and caches are empty).

## Stage 2: the queue and the simple changes

New files:
- `lib/offline/queue.ts`. Extract the sending loop from `lib/list/offline.ts` into a generic `flushEntries<T extends { id: string; attempts?; firstTriedAt?; lastCountedAt? }>(key, apply, opts)` and make `flushQueue` a thin wrapper, so `tests/unit/list-offline.test.ts` stays green unchanged (that file is the safety net for the extraction). The week queue lives at `week-queue:<householdId>`. Differences from the list queue:
  - `enqueue` reads the key back after `saveDraft` and returns false when the write did not hold; the screen then says "Couldn't keep that change on this phone" and does not apply it.
  - A merged entry is **moved to the tail**, not merged in place, so an entry can never end up ahead of the meal it refers to.
  - Cross-tab: wrap the flush in `navigator.locks.request("basket-week-flush", …)` where available.
  - Entries older than 7 days are dropped with `onDrop` (matches `lib/drafts.ts` expiry; refresh the stamp by rewriting the queue on app open).
- `lib/offline/ops.ts`:
  ```ts
  type WeekOp =
    | { kind: 'night.set'; weekId; day; slot; mealId; base: NightBase }
    | { kind: 'night.clear'; weekId; day; slot; base: NightBase }
    | { kind: 'night.move'; weekId; slot; from: Day; to: Day; base: { from: NightBase; to: NightBase } }   // stage 3
  | { kind: 'night.out'; weekId; day; out: boolean; base: NightBase & { out: boolean } }                 // stage 3
    | { kind: 'night.restore'; weekId; rows: WeekMeal[] }                                                    // undo
    | { kind: 'meal.create'; meal: MealInsertWithId }                                                        // stage 4a
    | { kind: 'meal.patch'; mealId; part: MealPart; value: unknown; base: unknown }
    | { kind: 'prep.mark'; weekMealId; itemId; done }
    | { kind: 'week.busy'; weekId; day; choice }
    | { kind: 'week.dayOff'; weekId; day; off }
    | { kind: 'verdict'; mealId; date; votes | 'skip' };                                                     // stage 5
  type NightBase = { mealId: string | null; rowId: string | null; servingsOverride: number | null; prepDone: string[] };
  type MealPart = 'name' | 'ingredients' | 'steps' | 'prep' | 'facts' | 'favorite' | 'regular' | 'personChanges';
  ```
  Pure functions: `targetOf(op)` (the merge key: a night, or meal+part, or prep step, or day flag), `mergeOp(queue, op)` (same target collapses; keeps the **oldest** `base`; an op that returns to its base is removed), `applyOps(weekData, meals, queue)` (the overlay), `inverseOf(op, before)` (for Undo), `describe(op, names)` (the lines in "What you see").
- `lib/offline/send.ts`: `sendOp(sb, op)` calls the existing query for each kind. `night.clear` deletes by `(week_id, day, slot)` as `setWeekMeal(…, null)` does. `meal.patch` for `favorite` / `regular` → `updateMeal`. A `23505` on `meal.create` counts as sent. After a good send, fold the op into the stored snapshot before removing it from the queue, so the screen does not flick back while the refetch is out.
- `components/week/WaitingLine.tsx`, `components/week/WaitingSheet.tsx`, `components/week/UndoLine.tsx` (new).

Changed:
- `components/useWeekData.ts`: `data = applyOps(serverData, queue)`; on `online` and on `SUBSCRIBED`: `await flushWeekQueue()` then `load()`; export `change(op)` (enqueue, re-overlay, flush if online) and `waiting` (count).
- `components/MealSheet.tsx`: `run(...)` for Take off, favorite and regular becomes `change(op)`; remove `!online` from the Take off button (line 374).
- `components/FavoritesScreen.tsx` `addToWeek` and `components/add-meal/AddMealScreen.tsx` `putOnDay` / `addFavorite`: read the week from the copy, `change({ kind: 'night.set', … })`. `getOrCreateWeek` stays the online path; offline uses the copied week id (next week's is pre-created in stage 1). With no week id in the copy: "Connect once to start this week."
- `components/prep/usePrepToDo.ts` `mark` and `components/prep/PrepCard.tsx`: enqueue `prep.mark`; drop the `disabled={offline}` and the "when you're back" line.
- `components/busy/BusyNightsSheet.tsx`, `components/basics/SchoolDaysSheet.tsx`: enqueue; drop the offline guards and lines.
- `lib/signout.ts` and `components/household/SignOutButton.tsx`: `beforeSignOut` flushes both queues; if entries remain, show the prompt (fixes audit P2-L1 for the list too).
- `lib/list/offline-strip.ts` `reconnectedStrip`: reuse for "All changes saved."

Tests:
- Unit (`tests/unit/week-ops.test.ts`, new): `mergeOp` table (set→clear→set, favorite on→off is empty, merged entry at the tail, create stays ahead of its night); `applyOps` is pure and idempotent; `inverseOf(op)` applied after `op` gives the start; `enqueue` returns false when storage refuses.
- Unit (`tests/unit/week-queue.test.ts`, new): refusal drops one and sends the rest; a network failure keeps order; a 7-day-old entry is dropped with `onDrop`; `list-offline.test.ts` unchanged and green.
- e2e (new `e2e/offline-week.spec.ts`, two browser contexts as the two phones): each row of the This-week table that says "Works", made offline on phone A, appears on phone B after A reconnects; "Waiting to send · N" counts down to gone; realtime from B while A has a waiting change does not remove A's change from A's screen; sign out with a waiting change shows the prompt.

## Stage 3: move, swap, and the conflict notice

- Migration `0026_week_nights.sql` (new): `week_move(p_week uuid, p_slot text, p_from text, p_to text) returns void`, `security invoker`, one transaction: lock both rows; if `p_to` is empty, `update … set day = p_to where id = from_row` (keeps the row id, so `prep_done`, a doubled amount and its leftovers link move with it); if taken, exchange the two rows' days through a temporary `day` value inside the function (the unique index is not deferrable and must stay so for the upsert in `setWeekMeal`; check the `day` check constraint allows a placeholder, or exchange `meal_id`, `servings_override`, `prep_done` and re-point `leftover_of` instead). Refuse (`check_violation`) when either night is a leftovers row; the client offers Move only on cooked nights. Grants as `prep_mark`. Until the function is deployed, the client can fall back to two writes (target first, then source), which fails safe.
- `lib/db/queries/weeks.ts`: `moveNight(sb, weekId, slot, from, to)`.
- `lib/offline/conflicts.ts` (new): `judge(base, current, mine): 'clean' | 'same' | 'conflict'` (plain deep-equal on the part), `Notice = { id, at, text, undo: WeekOp }`, stored at `week-notices:<householdId>`.
- `lib/offline/send.ts`: before each `night.*` and each `meal.patch` of a noticed part, read the current target (one small select), `judge`, send mine regardless, and on `'conflict'` add a notice whose `undo` restores `current`. `'same'` skips the write. The read-then-write gap is accepted (no notice in that sliver).
- The other phone's line: keep `lastMine: Map<target, { value, at }>` (in the snapshot's `meta`) for each change this phone made in the last 24 h. In `useWeekData.loadOnce`, when a fresh server value for a target differs from `lastMine` and no op for it is waiting, add the notice "The other phone changed Wednesday to Tacos." with `undo` = my last value. Clear `lastMine` for that target.
- UI: `components/week/ConflictNotice.tsx` (new), rendered in the `role="status"` region of `WeekScreen.tsx` beside `week-notice`; a Move row in `MealSheet.tsx` using `components/leftovers/NightPicker.tsx` for the night choice.

Tests:
- Unit: `judge` table; notice text for each kind; `lastMine` raises exactly one line and not for this phone's own echo.
- SQL (the project's migration test pattern): move to empty keeps the row id and `prep_done`; swap exchanges both; a leftovers night is refused; a member of another household is refused by RLS.
- e2e, two contexts: scenarios 1 to 4 and 6 above, each asserting the final week on both phones, the line on each phone, and that Undo restores the other phone's value on both.

## Stage 3, part 2: Night off

- Migration (same file, `0026_week_nights.sql`): `alter table weeks add column if not exists nights_out text[] not null default '{}'` with the same day check as `days_off`. Function `week_night_out(p_week uuid, p_day text, p_out boolean) returns void`, `security invoker`, one transaction: add or remove `p_day` with `array_append` / `array_remove` (never a whole-array write, so two phones marking different nights cannot clobber each other), and when `p_out` is true delete that day's `dinner` row in `week_meals` (its leftovers rows go with it through the existing `on delete cascade`). Grants as `prep_mark`. Realtime already covers `weeks`.
- Rule, both ways: a dinner and a night off never share a night. `setWeekMeal` for the `dinner` slot on a night-out day removes the day from `nights_out` in the same call (an `array_remove` update before the upsert).
- Night off is dinner only. Breakfasts and lunchboxes are untouched.
- Every week, mirroring Busy night (`households.busy_days` + `weeks.busy_days`, `setBusyChoice` in `lib/db/queries/busy.ts`): also add `households.nights_out text[]` with the same check, and a choice `'no' | 'week' | 'every'` set through `week_night_out(p_week, p_day, p_choice text)`. A night is shown as off when it is in either list **and has no dinner row**: a dinner put on an every-week night out wins for that week only, and the every-week mark stays. Choosing "this week" or "every week" takes this week's dinner off that night. The planner reads both lists. Op: `night.out` carries `choice` instead of `out`; the every-week part merges on its own target (household + day).
- `lib/db/queries/weeks.ts`: `setNightOut(sb, weekId, day, out)`; `Week` gains `nights_out`.
- Ops: `{ kind: 'night.out'; weekId; day; out; base: NightBase & { out: boolean } }`. Its `targetOf` is the same night target as `night.set` / `night.clear`, so they merge with each other and share one conflict check. `inverseOf` restores the dinner row and the mark.
- Planner: `openNights` (`lib/plan/inputs.ts:25`) takes `nightsOut` and leaves those days out; Plan my week never fills them. Unit test in the planner tests.
- Shopping list: nothing to change, since no `week_meals` row means no ingredients. Add a unit test that a night off adds nothing.
- UI: a "Night off · eating out" row in place of the dinner tile (`WeekScreen.tsx`); the night's sheet gets "Night off (eating out)" and, on a night off, "Plan a dinner here". Stage 1 copies `nights_out` with the week row.
- Tests: SQL (mark keeps the other phone's marks; mark removes the dinner and its leftovers; RLS refuses another household); e2e scenario 8 on two contexts.

## Stage 4a: meal editor offline (existing actions)

- `components/add-meal/AddMealScreen.tsx` `addDraft`: offline or on a network failure, build the row with `crypto.randomUUID()` and enqueue `meal.create` then `night.set`. Move the pure part of `saveMeal` (clean lines, veg swap name, `prepFor`, `factColumns`) into `buildMealInsert(draft)` in `lib/db/queries/meals.ts` so the phone and the server path share it. The allergy checks in `saveMeal` (`allergiesOf`, `refuseAllergySwaps`) run on the phone against the copied people **and** again at send time, where `sendOp` calls `saveMeal` with the given id; an `AllergySwapError` there is a refusal with its own line.
- `components/cook/AddStepsSheet.tsx`: enqueue `meal.patch` part `steps` with `base = was`. `sendOp` calls `setMealSteps(sb, id, steps, was)`; its "only while the meal still has those steps" guard is the conflict check: when it does not hold, read the current steps, write mine with `was = current`, and raise the notice.
- `components/prep/AheadSheet.tsx`: enqueue part `prep` (`setMealPrep`).
- `components/MealSheet.tsx`: `saveFacts` → part `facts`; `saveChanges` → part `personChanges`, after a local `swapAllergyFlags` check against the copy.
- The Search and Paste tabs, Find my dish and the photo picker show the online-only line when `useOffline()` is true (`components/add-meal/SearchTab.tsx`, `PasteTab.tsx`, `FindMyDish.tsx`).

Tests: unit for `buildMealInsert` equal to what `saveMeal` inserts today (golden); e2e: type a dinner offline, add it to a night, reconnect: one meal, on that night, on both phones, with its prep list; scenario 9 (refused allergy swap) end to end; steps edited on both phones raise one notice each and Undo works.

## Stage 4b: edit a saved meal's name and ingredients (new feature)

- `components/MealSheet.tsx`: an Edit row opening `components/add-meal/IngredientEditor.tsx` on the saved meal.
- `lib/db/queries/meals.ts`: `renameMeal`, `setMealIngredients` (clean with `cleanLines`, then `refreshPrep` unless `prep_by_hand`).
- Ops: `meal.patch` parts `name` and `ingredients`.
- The shopping list is built from ingredients, so `lib/useWeekList.ts` must rebuild from the overlaid meal offline. Check `tests/unit` list tests with an overlaid meal.
- Allergy flags are computed from the overlaid ingredients at once, offline included (`mealFlags` is pure).

Tests: unit for the overlay feeding `mealFlags` and the list; e2e scenario 6.

## Stage 5

`components/verdicts/VerdictCard.tsx` and `MealSheet.changeAnswer`: enqueue `verdict`; remove the offline banner. Optional: cache meal photos in the worker (cross-origin, opaque responses: measure before doing).

## Rules that must hold in every stage

- No change is shown as made unless it is stored on the phone or confirmed by the server.
- The week is never rendered from a copy that lacks its people.
- Nothing is ordered or spent from the queue: carts and Plan my week never enter it.
- No key or secret is stored on the phone; the copy holds only rows the signed-in member can already read.
- Sign-out and a change of user remove every byte of it.
