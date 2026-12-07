# Phase (g) — Prep reminders

*Design for the owner's OK. No code yet. Mockups: `g-mockups.png` (one board) and 9 artboards in `canvas/project/` (numbers below match). Current look, **light only**; the redesign restyles these with everything else.*

## The test
- Wednesday 7:30 pm, phone on the counter: "**Tomorrow: Slow-cooker three-bean chili.** Tonight: soak the dried beans. Tomorrow: start the slow cooker by 10:00 am."
- Thursday 9:30 am: "**Start the slow cooker by 10:00 am.**"
- A week of dinners that need nothing ahead: silence.
- Whoever soaks the beans taps **Done**, and the other parent isn't told again.

Nothing nags. No "nothing to do tonight", no counts, no streaks.

## What I checked first (facts that could have changed)

| Question | Answer | Source |
|---|---|---|
| Can Basket send notifications to an iPhone? | Yes, to a web app **added to the Home Screen**, iOS 16.4 or later. Not from a Safari tab. Permission can only be asked from a tap. No Apple developer account. They show on the Lock Screen, in Notification Center and on a paired Apple Watch, and follow Focus modes. | WebKit: https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/ |
| What does Next.js 16 recommend? | The guide shipped inside our installed Next.js (16.4.6): keys called VAPID, the `web-push` package on the server, a `push` and a `notificationclick` handler in the service worker, subscriptions stored in the database, and a no-cache header on `sw.js`. | `node_modules/next/dist/docs/01-app/02-guides/progressive-web-apps.md` (same as https://nextjs.org/docs/app/guides/progressive-web-apps) |
| Which `web-push`? | 4.0.0 (published November 2026), Node 16 or later. Its contact address must be a real `mailto:` or `https:` address; Apple refuses placeholder ones. | `npm view web-push`; https://unpkg.com/web-push@4.0.0/README.md |
| Anything newer on iPhone worth using? | Yes. From iOS 18.4 a message can carry its own title and text in a standard form ("declarative"), so the phone shows it even if the app's background worker was cleared or fails. The same message still works the old way everywhere else. And an old-style message that fails to show a notification can get the subscription cancelled by iOS. We send every message in the new form. | WebKit: https://webkit.org/blog/16535/meet-declarative-web-push/ |
| Can Supabase run something every 15 minutes and call our app? | Yes. Its scheduler (`pg_cron`) runs SQL on a schedule down to seconds; `pg_net` makes the web call (default 2-second timeout, which we raise); secrets go in Supabase Vault and are read at run time. Run history isn't cleaned up automatically, so we add a weekly clean-up. One caution from Supabase: a secret used in a call sits briefly in a queue table that database log-ins can read. Only the database owner can log in to ours. | https://supabase.com/docs/guides/cron/quickstart · https://supabase.com/docs/guides/database/extensions/pg_net · https://supabase.com/docs/guides/functions/schedule-functions |
| Could Vercel's own scheduler do it instead? | Not on the free plan: once a day at most, within an hour of the time asked. Confirms the owner's choice (question 7, answer A). | https://vercel.com/docs/cron-jobs/usage-and-pricing |

## 1. What a dinner needs ahead (06, 07, 08)

**Worked out once, when the meal is saved**, by plain patterns over the recipe's steps, ingredients and how it's cooked. No AI. Four kinds, plus a catch-all:

| Kind | Found from | Reads as | When |
|---|---|---|---|
| Thaw | frozen meat or fish in the ingredients; "thaw" or "defrost" in the steps | "Move the chicken from the freezer to the fridge" | the night before |
| Marinate | "marinate … 4 hours / overnight" | "Marinate the tofu" | that many hours before dinner; overnight or 8 hours and up = the night before; under an hour is just part of cooking |
| Soak | "soak … overnight / 6 hours" | "Soak the dried beans" | the same rule |
| Slow cooker | cooked in a slow cooker (phase a's "how it's cooked"), with "on low for 8 hours" or the recipe's total time | "Start the slow cooker" | that many hours before dinner (a range uses the longer time) |
| Anything else that says "overnight", "the night before" or "a day ahead" | the step itself | the step's first sentence | the night before |

Meals saved before this phase get theirs the first time they sit on a week. A recipe with no steps still gets thaw and slow-cooker reminders from its ingredients and how it's cooked.

**On the dinner's sheet (06):** one line, like the time-and-method line above it. "**Ahead:** soak the dried beans the night before · start the slow cooker by 10:00 am" with **Edit**. When there is nothing: "**Ahead:** nothing found" with **Add**, which opens the same sheet.

**Edit (07) — "To do ahead":** each item has its words (editable), a switch (off = never reminded, kept in the list), when ("The night before" or "Hours before dinner" with a number), and ✕ to remove. Under an hours item: "With dinner at 6:00 pm, that's by 10:00 am." **+ Add something to do ahead** adds a blank one. **Save**. With nothing found (08): "Nothing to do ahead for this one, as far as we can tell from the recipe."

The choices are saved with the meal, so a favorite remembers them next time.

## 2. In the app, for everyone (01, 09)

A card on This week, **To do ahead**, above Dinners. It lists what needs doing for **tonight's and tomorrow's dinner** and nothing else:
- "**Tonight** · Soak the dried beans · For Thursday's chili" — **Done**
- "**Tomorrow by 10:00 am** · Start the slow cooker · For Thursday's chili" — **Done**
- "**Today by 2:00 pm** · Marinate the tofu · For tonight's Crispy sesame tofu…"

**Done** marks it for the whole household: it leaves both phones' cards and no phone is told about it again. For a few seconds the row reads "Done" with **Undo**. An item also leaves by itself once its dinner has started. With nothing to do there is no card, and the week looks as it does today.

This card needs no notifications and no setup. It is there for anyone who hasn't allowed them.

Where it sits with phase (a)'s "How was dinner?" card: **To do ahead** first (it has a clock on it), the dinner question under it.

## 3. On the phone (02)

- **One evening summary**, at 7:30 pm unless you change it, **only on evenings when tomorrow's dinner has something to do**. Title: "Tomorrow: {dinner}". Text: "Tonight: soak the dried beans. Tomorrow: start the slow cooker by 10:00 am."
- **A timed reminder only when timing matters**: an "hours before dinner" item gets one message half an hour before its time. Title: "Start the slow cooker by 10:00 am". Text: "For tonight's {dinner}."
- **Quiet hours** (9:00 pm to 7:00 am unless changed): nothing is sent inside them. A timed reminder that would land there is not sent at all; it was already in the evening summary ("Tomorrow: start the slow cooker by 6:30 am").
- Nothing is sent for an item marked Done or switched off, or for a dinner taken off the week.
- Tapping a notification opens This week.
- Times are checked every 15 minutes, so the evening time and quiet hours are picked in quarter hours and a message can arrive up to a quarter hour after its time, never before.
- If the scheduler was down and comes back: an evening summary is still sent up to 90 minutes late (and never into quiet hours); a timed reminder is sent late only while its "by" time is still ahead.

## 4. Turning it on, each on your own phone (03, 04, 05)

A **Reminders** section in Household, under the budget.

**Off (03).** "Get a heads-up when a dinner needs a head start: thaw, soak, marinate, or start the slow cooker by a set time." / "One message the evening before, and a timed one only when timing matters. Each of you turns it on on your own phone." → **Turn on reminders on this phone** → the phone's own "Allow notifications?" question → a first message arrives at once: "**Reminders are on.** Basket will tell you the evening before when a dinner needs a head start." / "Either way, things to do ahead show on This week for everyone."

**On (04).** "✓ On for this phone", then:
- **Evening summary** — "The night before, if there's something to do" · switch, and "At" 7:30 pm
- **Timed reminders** — "Like "start the slow cooker by 10:00 am"" · switch
- **Quiet hours** — "Nothing is sent between these" · 9:00 pm to 7:00 am
- **Dinner is usually at** — "For everyone in the household" · 6:00 pm
- **Send a test** · **Turn off on this phone**

The first three are yours (they follow your account to any phone you turn on). Dinner time is the household's. Turning off is one tap, no question asked, and removes this phone from the list at once. Signing out does the same.

**Other states (05).**
| State | What shows |
|---|---|
| iPhone, Basket open in Safari | "**On iPhone, reminders need the Home Screen icon**" / "In Safari, tap Share, then "Add to Home Screen". Open Basket from that icon and come back here." No button. |
| You tapped "Don't Allow" earlier | "**Notifications are blocked for Basket on this phone**" / "Allow them in your phone's Settings, under Notifications, then Basket. Then come back and turn reminders on." |
| A phone or browser that can't (iPhone before iOS 16.4) | "This phone can't get notifications from Basket. Things to do ahead still show on This week." |
| Turning on failed | "That didn't turn on. Try again." with the button |
| No signal | "You're offline. Reminders can be changed when you're back." Button off. |
| Test sent | "Sent. It should arrive within a minute. If it doesn't, check that your phone isn't on Do Not Disturb." |
| A setting didn't save | "That didn't save. Try again." (existing wording); the control goes back to what is saved |
| Loading | The section's card as a grey block, as elsewhere on Household |
| The phone dropped its link by itself (reinstalled, cleared) | Next time Basket opens it quietly links again if notifications are still allowed; otherwise the section shows "Off" with the button. |

## 5. Every other state
| Case | What happens |
|---|---|
| Both phones on | Each gets the message. The first **Done** clears the card on both and stops later messages for both. |
| One phone on, one not | The other parent still sees the card. |
| A dinner moved to another day | Its reminders move with it; anything marked Done stays done. |
| A dinner swapped for another | The old dinner's reminders are gone; the new one's apply. |
| Tomorrow is in next week's plan (Saturday evening, week starts Sunday) | Works: it looks at dates, not at "this week". |
| A leftovers night (phase b) | Nothing to do ahead; never reminded. |
| Very long words (08, 09) | Wrap on the card; the notification is cut by the phone, so the thing to do comes first and the dinner's name last. |
| Two items edited on two phones at once | The last Save wins for that meal's list. |
| The person leaves the household | Their phone stops getting anything at the next check. |
| Daylight saving, travel | Times follow the household's time zone, which is already saved. |
| Phone on Do Not Disturb or a Focus | The phone holds it back; that is the phone's rule. The card is still in the app. |

## 6. How it runs (question 7, answer A)

1. Every 15 minutes the database's own scheduler runs one small database function. If nobody has reminders on, it stops there.
2. Otherwise it calls one address on our app, `/api/cron/reminders`, with a long random secret kept in Supabase's vault. The app refuses any call without it.
3. The app asks the database one narrow question through a second function that also demands the secret: "for people with reminders on: their settings, their household's dinner time and time zone, tonight's and tomorrow's dinners with what's to do ahead and what's done, and their phones' addresses." Nothing else can be read that way: no lists, no budget, no people, no kids.
4. Plain code decides what is due now. Before sending, each message is claimed in the database, so a message can never go out twice, even if two checks overlap.
5. It sends through the standard phone-notification services (Apple, Google, Mozilla, Microsoft only; any other address is refused). A phone that has gone away for good is removed.

There is **no all-powerful key** anywhere: the app holds only its own send keys and the cron secret. **No AI, no paid call**: sending notifications is free, so the spend guard (S1) is not involved; the test button is limited to five a day per person anyway.

## Data (migration 0014, adds only)
- `meals.prep` — the things to do ahead for a meal (null until worked out).
- `households.dinner_time` — default 6:00 pm; members may change it.
- `week_meals.prep_done` — which things are done for that dinner.
- `push_subscriptions` — one row per person per phone: the phone's notification address and keys. Only that person can read or change their rows; pgTAP tests prove another household, and another member of the same household, can't.
- `reminder_prefs` — one row per person: evening on and time, timed on, quiet hours. Same rule.
- `reminder_sends` — what was already sent (to never repeat). Nobody can read or write it except the functions; cleared after 14 days.
- Functions: `reminders_tick` (scheduler only), `reminders_material`, `reminders_claim` and `reminders_report` (cron secret only), `prep_mark` (members; marks one thing done or not done without racing the other phone), `push_test_allowed` (signed-in; the five-a-day limit).
- The scheduler job itself, and a weekly clean-up of its history.
- Kids: nothing new. No child's name or age is in any notification or leaves the database.

## What the owner sets up
| When | What |
|---|---|
| Before release (controller does it; you approve) | Four values in Vercel: `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` (generated once; changing them later turns everyone's reminders off until they turn them on again), `VAPID_SUBJECT` (a `mailto:` address you read; Apple and Google may use it if something goes wrong), `CRON_SECRET`. Two values in Supabase's vault: the same secret and the app's address. |
| On the iPhone | Use Basket from the **Home Screen icon** (Safari → Share → Add to Home Screen), iOS 16.4 or later. Household → Reminders → **Turn on reminders on this phone** → Allow. |
| On the Android phone | The same button, in Chrome or the installed app → Allow. |
| If nothing arrives | Check Focus / Do Not Disturb, then Settings → Notifications → Basket. **Send a test** tells you in a minute. |

## Built from what exists
`Sheet`, `pillButton`/`primaryButton`/`textInput`, the facts line pattern from phase (a) (`MealFacts`), the card pattern of the after-dinner question, `subscribeHousehold` (the week's one subscription already carries `week_meals` and `meals`), the service worker, the `kroger_links` owner-only pattern, `kroger_spend`'s definer-function pattern. New shared pieces, each small so the redesign restyles them once: `PrepCard`, `AheadLine`, `AheadSheet`, `RemindersSection`, `Switch`. Plain logic: `lib/domain/prep.ts` (finding what to do ahead, its words and times), `lib/reminders/due.ts` (what is due now), `lib/reminders/message.ts` (the words).

## What I'm arguing against building
- **AI to read prep out of recipes.** The phase overview left it optional. Five patterns cover what families actually do ahead; anything missed is one "+ Add" away and then remembered. An AI pass would also be a paid call on every save.
- **A reminder for everything.** No "preheat the oven", no "dinner in an hour", no "you haven't planned Thursday". Only things that fail if you learn of them at 5 pm.
- **A morning summary as well.** The evening one plus timed ones cover it; a second daily message is how apps get muted.
- **Snooze, and notification action buttons.** They behave differently on iPhone and Android; Done lives in the app, one tap from the notification.
- **A "how was dinner?" notification.** The owner already chose the in-app card (question 2).
- **Ringing cook timers on a locked phone.** See phase (f), question 1.
- **Per-dinner dinner times.** One usual time for the household; change the hours on an item if a day is different.

## Checks done on the mockups
Rendered in WebKit (402×874 @3x) and Chromium (412×915 @2.625x) at the same time; every artboard viewed in both. Measured: lowest text contrast 5.3:1; every button, link, switch and input at least 44 px both ways; no text under 12 px; nothing runs off at 402 px, and again with every frame narrowed to 360 px in both browsers; no sheet content clipped.

## Judgment calls made for you (and the cost if wrong)
| Call | If it's wrong |
|---|---|
| Evening summary at 7:30 pm, quiet hours 9 pm–7 am, dinner at 6 pm, all changeable. | A first message at an odd time; one setting each. |
| A timed reminder arrives 30 minutes before its "by" time. | Too early or too tight; one constant. |
| A timed reminder inside quiet hours is dropped, not moved. | A 6:30 am slow-cooker start relies on the evening summary and the card. |
| A slow-cooker range ("6 to 8 hours") uses the longer time. | The cooker goes on up to two hours early; never a raw dinner. |
| "Done" is shared by the household; settings are per person. | If you'd rather each parent tick separately, it's a different table. |
| The card covers tonight's and tomorrow's dinners only. | Something two days ahead (a long brine) shows a day late; add it as "the night before" of the night before by hand. Rare. |
| Thaw is always "the night before", fridge method. | A family that thaws in water the same day switches that item to hours. |
| Dinner time lives on the household, not per day. | Late-practice nights need the hours nudged by hand. |
| The pull design: the app fetches what it needs through a secret-guarded function, rather than the database posting it. | Either works; this one keeps phone addresses out of the scheduler's queue table. |
| Five test messages a day per person. | A sixth says "That's enough tests for today." |
| No reminders for breakfast or lunch (phase h). | Add when h asks for it. |
