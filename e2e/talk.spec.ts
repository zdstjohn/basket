import { expect, test, type Page } from "@playwright/test";
import { routeFoodImages } from "./helpers/fixtures";
import { createHousehold } from "./helpers/household";
import { seedFavorites } from "./helpers/db";
import { pinToday } from "./helpers/clock";
import { soup } from "../lib/fixtures/soup";
import { nightOf } from "./helpers/week";

// Talk to Basket (docs/superpowers/specs/2026-12-15-talk-to-basket-design.md). Local e2e runs with AI_FAKE=1, whose
// suggest answer is the first two favorites plus "Sheet-pan chicken fajitas", and RECIPE_SEARCH_FAKE=1.
test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => routeFoodImages(page));

const FAVORITES = ["Lentil soup", "White bean chili"];
const SAID = "something quick with chicken";

/** A browser speech engine that hears one sentence, then stops. */
async function fakeSpeech(page: Page): Promise<void> {
  await page.addInitScript((said) => {
    class FakeRecognition {
      lang = "";
      interimResults = false;
      continuous = false;
      onresult: ((e: unknown) => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      onend: ((e: unknown) => void) | null = null;
      start() {
        void Promise.resolve().then(() => {
          this.onresult?.({ results: [[{ transcript: said }]] });
          this.onend?.({});
        });
      }
      stop() {
        this.onend?.({});
      }
    }
    Object.defineProperty(window, "SpeechRecognition", { value: FakeRecognition, configurable: true, writable: true });
    Object.defineProperty(window, "webkitSpeechRecognition", { value: FakeRecognition, configurable: true, writable: true });
  }, SAID);
}

/** Resolves when the page asks the recipe search for exactly these words. */
function searchFor(page: Page, words: string) {
  return page.waitForRequest((r) => r.url().includes("/api/recipes/search") && r.method() === "POST" && r.postDataJSON()?.query === words, {
    timeout: 15_000,
  });
}

/** A browser that can't turn speech into text. */
async function noSpeech(page: Page): Promise<void> {
  await page.addInitScript(() => {
    for (const name of ["SpeechRecognition", "webkitSpeechRecognition"]) {
      Object.defineProperty(window, name, { value: undefined, configurable: true, writable: true });
    }
  });
}

/** A household with two favorites, on Tuesday at noon with nothing planned, on This week with the talk sheet open. */
async function openTalk(page: Page, label: string) {
  const email = await createHousehold(page, label);
  await seedFavorites(
    email,
    FAVORITES.map((name) => ({ meal: { ...soup, name } })),
  );
  await pinToday(page, "tue");
  await page.goto("/week");
  await page.getByRole("button", { name: "Talk to Basket", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Talk to Basket" });
  await expect(sheet).toBeVisible();
  return sheet;
}

test("type an ask, see cards, and Put on Tuesday puts a favorite on Tuesday", async ({ page }) => {
  const sheet = await openTalk(page, "talk-put");
  await sheet.getByLabel("What would you like?").fill(SAID);
  await sheet.getByRole("button", { name: "Ask", exact: true }).click();
  const cards = sheet.locator('[data-testid^="idea-"]');
  await expect(cards).toHaveCount(3);
  await expect(sheet.getByTestId("idea-new")).toContainText("Sheet-pan chicken fajitas");
  const first = sheet.locator('[data-testid^="idea-"]:not([data-testid="idea-new"])').first();
  const text = (await first.textContent()) ?? "";
  const name = FAVORITES.find((f) => text.includes(f));
  expect(name).toBeTruthy();
  await first.getByRole("button", { name: "Put on Tuesday" }).click();
  await expect(sheet).toBeHidden();
  await expect(nightOf(page, "tue")).toContainText(name!);
});

test("talking fills the box", async ({ page }) => {
  await fakeSpeech(page);
  const sheet = await openTalk(page, "talk-mic");
  await sheet.getByRole("button", { name: "Talk to Basket", exact: true }).click();
  await expect(sheet.getByLabel("What would you like?")).toHaveValue(SAID);
  await expect(sheet.getByRole("button", { name: "Stop listening" })).toHaveCount(0);
});

test("a refused gate shows its line", async ({ page }) => {
  await page.route("**/api/meals/suggest", (route) => route.fulfill({ status: 402, json: { error: "cap_reached" } }));
  const sheet = await openTalk(page, "talk-cap");
  await sheet.getByLabel("What would you like?").fill(SAID);
  await sheet.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(sheet.getByText("Basket can’t suggest more today.")).toBeVisible();
  await expect(sheet.locator('[data-testid^="idea-"]')).toHaveCount(0);
});

test("no mic support shows the keyboard line", async ({ page }) => {
  await noSpeech(page);
  const sheet = await openTalk(page, "talk-nomic");
  await sheet.getByRole("button", { name: "Talk to Basket", exact: true }).click();
  await expect(sheet.getByText("Use the microphone on your keyboard to talk.")).toBeVisible();
  await expect(sheet.getByLabel("What would you like?")).toBeFocused();
});

test("a new idea opens Add a dinner searching its title", async ({ page }) => {
  const sheet = await openTalk(page, "talk-new");
  await sheet.getByLabel("What would you like?").fill(SAID);
  await sheet.getByRole("button", { name: "Ask", exact: true }).click();
  const searched = searchFor(page, "Sheet-pan chicken fajitas");
  await sheet.getByTestId("idea-new").getByRole("link", { name: "Put on Tuesday" }).click();
  await expect(page.getByLabel(/What.s for dinner\?/)).toHaveValue("Sheet-pan chicken fajitas");
  await searched; // the search runs by itself (the local fake search has no fajitas, so its result is the empty line)
});

test("on Add a dinner, a new idea searches its title right there", async ({ page }) => {
  const email = await createHousehold(page, "talk-add");
  await seedFavorites(email, FAVORITES.map((name) => ({ meal: { ...soup, name } })));
  await pinToday(page, "tue");
  await page.goto("/week/add?day=thu&slot=dinner");
  await page.getByRole("button", { name: "Talk to Basket", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Talk to Basket" });
  await sheet.getByLabel("What would you like?").fill(SAID);
  await sheet.getByRole("button", { name: "Ask", exact: true }).click();
  const searched = searchFor(page, "Sheet-pan chicken fajitas");
  await sheet.getByTestId("idea-new").getByRole("button", { name: "Put on Thursday" }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByLabel(/What.s for dinner\?/)).toHaveValue("Sheet-pan chicken fajitas");
  await searched;
});
