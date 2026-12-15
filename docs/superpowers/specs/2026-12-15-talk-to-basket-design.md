# Talk to Basket: dinner ideas from what you say

Approved by the owner Dec 14, 22:36 PT.

## Why
Plan out loud, fast and hands free: say "something quick tonight, we have chicken, the kids want tacos" and get dinners to pick from, already fitted to the family (Mom vegetarian, the kids' allergies and won't-eats, the budget, what is on the week).

## What it does
- A mic button on This week and on Add a dinner.
- Tap it and talk; your words appear as text as you speak (you can fix them by typing). Stop by tapping again or pausing.
- Basket shows 3 to 5 dinner cards: favorites that fit first, then new ideas. Each card says why it fits in one line, shows allergy lines like any dinner, and has "Put on <night>".
- To refine, talk (or type) again: "no, something without rice". Basket keeps what you said before in this session, up to 5 asks, then starts fresh.
- Where the browser cannot listen (Firefox, some installed iPhone apps), the mic opens the text box with: "Use the microphone on your keyboard to talk."

## Approaches
1. **One ask, one answer, refine by asking again (chosen).** One AI call per ask, the same model and spending limits as Plan my week.
2. A spoken back-and-forth where Basket talks back: about twice the build and more AI use. Not now.
3. Keyboard dictation only, into recipe search: works today but knows nothing about the family. Too little.

## How
- Listening: the browser's own speech recognition (`SpeechRecognition` / `webkitSpeechRecognition`). Basket never records or stores audio; the browser turns speech into text (Google in Chrome, Apple in Safari). A one-line note under the mic says so the first time.
- New route `POST /api/meals/suggest` with `{ asks: string[] }` (the session's asks, newest last, each at most 500 characters). The server reads the household, people, this week and favorites with the user's session and RLS, passes `aiGate` (refused → "Basket can't suggest more today."), and calls `generateStructured` with a schema: `{ ideas: [{ kind: "favorite", mealId, why } | { kind: "new", title, why }] }` (3 to 5). Favorites must be real ids from the household; anything else is dropped.
- New ideas: "Put on <night>" runs the existing recipe search for that title and opens its result in Add a dinner, so recipes, prices and allergy checks come from the existing path.
- Allergy lines: favorites use `mealFlags` as today. The prompt is told every allergy and won't-eat, but the cards never rely on the model for safety: flags come from the code.
- Never orders or spends money; nothing is saved until "Put on" is tapped.
- `AI_FAKE=1` returns fixed ideas for tests.

## Constraints
- Allergy wording never understates a risk.
- No secrets in the client; the AI key stays server-side.
- Offline: the mic shows "Ideas need a connection."

## Tests
- Unit: the schema guard drops unknown meal ids and caps at 5; the asks list is capped at 5 and 500 characters each.
- e2e (fake AI, fake speech): type an ask, see cards, "Put on Tuesday" puts a favorite on Tuesday; a refusal from the gate shows its line; no mic support shows the keyboard line.
