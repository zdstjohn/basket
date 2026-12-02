# Phase (f) — Cook mode

*Design for the owner's OK. No code yet. Mockups: `f-mockups.png` (one board) and 12 artboards in `canvas/project/` (numbers below match). Current look, **light only**; the redesign restyles these with everything else.*

## The test
A parent at the stove at 5 pm, hands messy, one finger free:
- Tonight's dinner → **Start cooking**. Two taps from This week.
- Each screen is one step in large type, with only that step's ingredients, already in our family's amounts.
- "Simmer 20 minutes" has a button. One tap starts it, it follows you to the next steps, and it rings.
- The screen doesn't go dark.

## What I checked first (facts that could have changed)

| Question | Answer | Source |
|---|---|---|
| Does the screen-on feature (Screen Wake Lock) work in Basket installed on an iPhone Home Screen? | **Yes from iOS 18.4. No before that.** It was broken in Home Screen apps from iOS 16.4 through 18.3 and Apple fixed it in 18.4 (March 2025). A December 2025 report of it breaking again on iOS 26.1 was withdrawn by its author. It works in Android Chrome. | WebKit bug 254545, comments 65–70: https://bugs.webkit.org/show_bug.cgi?id=254545 |
| Does the lock survive leaving the app? | No. The phone drops it whenever the page is hidden, and can refuse it on low battery. The app must ask again each time it comes back. | MDN: https://developer.mozilla.org/en-US/docs/Web/API/Screen_Wake_Lock_API |
| Will a timer sound play with the iPhone's ringer switched to silent? | Not reliably. Web sound follows the silent switch on iPhone (WebKit bug 237322, still open). A newer setting (`navigator.audioSession.type = "playback"`) can lift that on recent iOS; the plan turns it on where it exists and treats it as a bonus. | https://bugs.webkit.org/show_bug.cgi?id=237322 · https://developer.mozilla.org/en-US/docs/Web/API/Audio_Session_API |
| How does a Next.js 16 app get a page to open with no signal? | Only through a service worker. The built-in offline feature is experimental and covers moving between pages, not opening one cold. Basket already has a small hand-written worker for the shopping list; Cook mode extends that one. | Installed docs, `node_modules/next/dist/docs/01-app/02-guides/offline-support.md` and `progressive-web-apps.md` |

**What this means for the design.** The screen stays on for our iPhone only if it runs iOS 18.4 or later (any iPhone bought in the last two years does; an iPhone 17 ships with iOS 26). On an older iPhone the app says so in one quiet line instead of pretending. A timer never depends on sound alone: when it ends, the top of the screen turns dark with the timer's name, and Android also buzzes. **A timer can only ring while Cook mode is on screen.** A web app cannot ring a locked phone by itself; that is why the screen is held on. This still needs one check on the real iPhone before release (plan Task 8).

## 1. The way in (01)
The meal sheet gets one green button, **Start cooking**, above "Open the full recipe". It is there for every dinner, with steps or without. Nothing is added to the week screen itself: the week is about to gain the after-dinner card, busy nights and Plan my week, and tonight's row is already one tap from this button.

## 2. Get ready (02)
The first screen is everything you need, so nothing is a surprise at step 4.
- The meal's name; "7 steps · 40 min · from **Budget Bytes**" (the name links to the recipe's page).
- Any per-person notes from phase (a): "**Daughter (4):** no mushrooms". Mom's swap, when the meal has meat: "**Mom:** chickpeas instead of the chicken".
- "What you need", every ingredient with its amount.
- "The screen stays on while you cook."
- **Start with step 1**.

Opening a recipe you already started today goes straight back to the step you were on.

## 3. One step per screen (03, 11)
- Top bar: ✕ (stop cooking), "Step 3 of 7", the meal name, and **Ingredients** (opens the full list as a sheet, from any step).
- The step, in 26 px type. A very long step drops to 23 px and scrolls; the buttons never move (11).
- A timer button for each time found in the step: "**Start 8 min timer**".
- "For this step": the ingredients this step names, with amounts. A food used in more than one step says so: "vegetable broth · 4 cups in all", because the recipe doesn't tell us how it's split.
- Bottom: **Back** and **Next step**, 60 px tall. The last step says **Done cooking** and returns to This week.
- No swiping, no progress ring, no "well done". Words only: "Step 3 of 7".

**Which ingredients belong to a step** is plain word matching: an ingredient is shown on a step when its name (or its last word: "thighs" for chicken thighs is not enough, "chicken" is) appears in the step's text, singular or plural. Ingredients no step mentions still appear on Get ready and under **Ingredients**. No AI.

## 4. Amounts for our family, and Mom's swap (06)
- Amounts are the shopping list's amounts before rounding to packages: scaled to our 3.8 servings, with meat cut to the people who eat it. Shown as kitchen fractions (½, ⅓, ¼, ¾), never "0.475 lb".
- When the recipe's size is within 10% of ours (it makes 4, we need 3.8), amounts are left exactly as the recipe wrote them and the list is headed "makes 4 servings, right for your family". Nobody wants "7½ oz mushrooms" from an 8 oz pack.
- When they differ, the list is headed "for your family" and one line explains: "The recipe makes 8 servings. This list is cut to your 3.8, so go by it and not by numbers in the step." We never rewrite the recipe's own sentences.
- **Mom's swap** appears in a green box on every step that names the meat or fish: "**Mom:** ½ can chickpeas instead of the chicken." Her chickpeas are in that step's list ("for Mom"), and the chicken says who it is for ("for 4 of you").
- A person's leave-out or swap from phase (a) shows the same way in a grey box on the steps that name that food: "**Daughter (4):** no mushrooms" or "**Daughter (4):** zucchini instead of mushrooms".
- An allergy warning added "anyway" in phase (a) stays at the top of Get ready, in its red box, word for word as on the meal sheet. Cook mode adds no allergy wording of its own.

## 5. Timers (03, 04, 05, 09)
- **Found in the step.** "8 minutes", "20 min", "1 hour 15 minutes", "1½ hours", "30 seconds", "2 to 3 minutes" (starts at the shorter time). "Overnight" and oven temperatures are not timers.
- **One tap starts it.** The button turns into "Broil 1:48 left · **Stop**". Its name is the step's first cooking word (Simmer, Bake, Broil, Rest…), or "Step 3" if there isn't one.
- **They follow you.** Running timers sit as pills under the top bar on every step and on the no-steps screen (04, 11). Tapping a pill goes to its step. Up to six at once; a seventh says "Six timers are already running."
- **When one is done (05):** the top of the screen turns dark: "**Simmer is done** · From step 3 · 20 minutes", with **Stop** and **5 more minutes** (**1 more minute** for timers under ten minutes). It beeps for up to a minute; Android also buzzes. It stays until you tap Stop.
- **Set a timer (09)** by hand from the no-steps screen, or from **Ingredients** on any step: 5, 10, 15, 20, 30, 45 min, or type the minutes; optional name.
- **If you leave the app** and come back, timers show the right time left; one that ended while you were away shows as done at once. Timers survive a reload.
- **Leaving Cook mode with a timer running (12):** "A timer is still running. Bread has 2:10 left. Timers only ring while this screen is open." → **Keep cooking** · Leave and stop the timer.
- On step screens with a timer: "Timers ring while this screen is open, on any step."

## 6. No steps saved: the fallback (07, 08)
Because of Spoonacular's terms, steps are kept only when they came from the recipe's own page or from a recipe you pasted. A recipe found through Spoonacular whose own page has no readable steps, and a meal you typed by hand, have none. That is a normal state here, not an error.

**The no-steps screen (07)** keeps everything Cook mode can still do:
- "**We don't have the steps for this one**" / "Follow them on Minimalist Baker. Your amounts and timers stay here, and the screen stays on."
- **Open the recipe on Minimalist Baker** (opens the recipe's page; Basket stays open underneath with the screen on).
- **Set a timer**.
- "What you need · for your family", with Mom's swap and per-person notes exactly as on Get ready.
- **Add the steps yourself** / "Paste them in once and they'll show one at a time."
- **Done cooking**.

A meal with no link (typed by hand) says "**This one has no steps yet**" / "Your amounts and timers are here, and the screen stays on." and has no Open button.

**Add the steps (08).** "Paste or type them, one step on each line. Only your household sees them." As you type: "4 steps · 3 timers found". **Save steps**. Numbers and bullets at the start of a line are dropped; blank lines are ignored; the same limits as phase (a) apply (60 steps, 1,000 characters each). Saved to that meal for both phones; the meal then cooks step by step, tonight and every time after. No AI is used.

**While phase (a) is still reading the recipe's page** for a meal saved earlier, Cook mode shows "Getting this recipe's steps…" for a few seconds, then the steps or the no-steps screen (10).

## 7. Works with no signal, once opened (10)
- The first time a recipe is opened in Cook mode on a phone, its steps, ingredients and the family's amounts are kept on that phone for 7 days, and the Cook screen itself is kept like the shopping list page already is.
- With no signal and a recipe kept on this phone: everything works; one line on Get ready says "No signal. This recipe is saved on this phone."
- With no signal and a recipe never opened here: "**You're offline, and this recipe isn't on this phone yet**" / "Open it once with signal and it will work without it after that." → **Back to this week**.
- Signing out removes the kept recipes from the phone, as it already does for the list.

## 8. Every state
| State | What shows |
|---|---|
| Opening | Three grey bars, then the screen. "Getting this recipe's steps…" only if phase (a)'s fill-in is running. |
| Couldn't load | "We couldn't open this recipe." · **Try again** · Back to this week |
| Offline, kept | Normal, plus the "No signal" line on Get ready |
| Offline, not kept | The message in section 7 |
| No steps | Section 6 |
| A step names no ingredient | No "For this step" block; nothing else changes |
| No time in a step | No timer button on that step |
| Very long name | One line with "…" in the top bar; wraps fully on Get ready |
| Very long step | Smaller type, scrolls inside the step; buttons stay put |
| Phone can't hold the screen on (iPhone before iOS 18.4, low-power refusals) | "This phone may dim the screen while you cook. Tap it now and then to keep it awake." in place of "The screen stays on…" |
| Steps didn't save | "That didn't save. Try again." (existing wording); what you typed stays |
| The dinner was taken off the week on the other phone | Cook mode keeps going with what it has; closing it returns to the week as it now is |
| Both phones cooking the same dinner | Each phone has its own place and its own timers. Nothing is shared and nothing fights. Steps added on one phone appear on the other the next time it opens the recipe. |
| A person removed since the meal was saved | Their note is dropped; amounts follow who is in the household now |

## Data
**No migration** (as planned). Steps come from `meals.steps` (phase a2). "Add the steps yourself" writes that same column on the household's own row, under the rules that already protect `meals`. The place you were, the timers and the offline copy live on the phone only (`cook:` keys, removed at sign-out and after 7 days).

## Built from what exists
`Sheet`, `pillButton`/`primaryButton`/`textInput`, the green swap box and grey dislike box from phase (a) (`components/flags`), `scaleMeal`'s rules through `eatersOf`, `cleanSteps`, the service worker and `lib/drafts.ts`. New shared pieces, each small so the redesign restyles them once: `CookScreen`, `CookStep`, `TimerStrip`, `TimerDone`, `SetTimerSheet`, `AddStepsSheet`, `NoSteps`. Plain logic with no screen in it, in `lib/cook`: `lines.ts` (which ingredients a step names, kitchen amounts, pasted-steps splitter) and `timers.ts` (finding times, naming, time left).

## What I'm arguing against building
- **A "Cook" button on the week row, or a "tonight" card.** The week screen is getting three other additions; the meal sheet is one tap away.
- **Ringing a locked phone with a push notification.** It needs the reminders work from phase (g) plus a once-a-minute schedule, and still can't be trusted to the minute. Holding the screen on does the job. (Question 1.)
- **Reading steps aloud, voice control, swipe gestures, per-step photos, "mark as cooked".** None is in the prompt; each adds states to design and test.
- **AI to match ingredients to steps or to split pasted steps.** Word matching is right most of the time, and when it misses, the full list is one tap away.
- **Rewriting numbers inside the recipe's sentences.** It would be wrong often enough to hurt trust; the scaled list beside the step is honest.

## Checks done on the mockups
Rendered in WebKit (402×874 @3x) and Chromium (412×915 @2.625x) at the same time; every artboard viewed in both. Measured: lowest text contrast 5.32:1; every button, link and input at least 44 px both ways (the main buttons are 56–60 px); no text under 12 px; nothing runs off at 402 px, and again with every frame narrowed to 360 px in both browsers; no sheet content clipped.

## Judgment calls made for you (and the cost if wrong)
| Call | If it's wrong |
|---|---|
| The way in is the meal sheet only. | One extra tap at 5 pm. A "Cook" pill on today's row can be added later in one place. |
| Within 10% of the recipe's size, amounts are shown unscaled. | Slightly more or less food than the list bought for; the list itself is unchanged. One constant. |
| An ingredient named in several steps shows its whole amount with "in all". | You do the split in your head, as with a paper recipe. |
| A range ("25 to 30 minutes") starts at the shorter time, with "5 more minutes" when it rings. | An extra tap for the longer bake; never an overcooked dinner. |
| Timers stop when you leave Cook mode (after asking once). | A timer you wanted is gone; you were told. Keeps "it didn't ring" from ever being silent. |
| Timer sound is a short repeating beep made by the app; no sound file. | Plain sound. A file can replace it later. |
| Offline copies last 7 days per phone. | A recipe cooked every two weeks needs signal once when reopened. One constant. |
| "Add the steps yourself" is included. | About an hour of build for a sheet few may use. Without it, a no-steps recipe never gets better. |
| Your place in a recipe is remembered until the end of the day, then starts at Get ready. | Coming back to a half-cooked dinner after midnight starts at the top. |
| Old iPhones get an honest line, not a workaround (the hidden-video trick drains battery and breaks often). | A family on iOS 18.3 or older taps the screen now and then. |
