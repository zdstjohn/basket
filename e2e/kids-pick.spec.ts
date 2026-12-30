import { expect, test, type Page } from "@playwright/test";
import { createHousehold, FAMILY, type PersonInput } from "./helpers/household";
import { routeFoodImages } from "./helpers/fixtures";
import { clientFor, seedFavorites } from "./helpers/db";
import { pinToday } from "./helpers/clock";
import { setLook } from "./helpers/look";
import { nextButton, onQuestion, planButton } from "./helpers/plan";
import { audit } from "./helpers/audit";
import { PLAN_MEALS } from "../lib/fixtures/plan";

// Requests from a worker-controlled page can skip page.route on WebKit.
test.use({ serviceWorkers: "block" });

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "android-small" && !testInfo.title.includes("every size"), "layout check only");
  await routeFoodImages(page);
  await pinToday(page, "sun");
  await page.addInitScript(() => {
    localStorage.setItem("basket:plan-new-count", "0");
    // The device's voice, written down instead of heard.
    const said: string[] = [];
    Object.assign(window, { said });
    class Words { constructor(public text: string) {} }
    Object.defineProperty(window, "SpeechSynthesisUtterance", { value: Words, configurable: true });
    Object.defineProperty(window, "speechSynthesis", { value: { cancel() {}, speak: (w: Words) => said.push(w.text) }, configurable: true });
  });
});

const KIDS: PersonInput[] = [{ name: "Dad", age: 38 }, { name: "Maya", age: 8 }, { name: "Theo", age: 6 }, { name: "June", age: 4 }];
const turn = (page: Page) => page.getByTestId("kid-turn");
const picked = (page: Page) => page.getByTestId("kid-picked");
/** The dinners on the kid's screen: each is one big button. */
const three = (page: Page) => turn(page).locator("li > button:first-child");
/** The last one: a kid's screen lies over the question, which can hold a button of the same name. */
const go = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).last().click();
const pickedName = async (page: Page) => (await picked(page).locator("#kid-title > span").nth(1).textContent())!;

/** A family whose saved dinners all have a photo (unless `photos` is false), at the kids' question. */
async function atKids(page: Page, o: { people?: PersonInput[]; photos?: boolean; /** On the first question. */ before?: () => Promise<void> } = {}): Promise<string> {
  const email = await createHousehold(page, "kids", o.people ?? KIDS);
  await seedFavorites(email, PLAN_MEALS.map((meal) => ({ meal })));
  if (o.photos !== false) {
    const sb = await clientFor(email);
    const { data } = await sb.from("meals").select("id, name");
    for (const m of data ?? []) {
      const { error } = await sb.from("meals").update({ photo_url: `https://images.example.test/${m.name.toLowerCase().replace(/\W+/g, "-")}.jpg` }).eq("id", m.id);
      expect(error).toBeNull();
    }
  }
  if (o.before) {
    await page.goto("/week/plan");
    await expect(nextButton(page)).toBeEnabled({ timeout: 15_000 });
    await o.before();
    await nextButton(page).click();
    await expect(onQuestion.foods(page)).toBeVisible();
    await nextButton(page).click();
    await expect(onQuestion.nights(page)).toBeVisible();
  } else await page.goto("/week/plan?step=nights");
  await expect(nextButton(page)).toBeEnabled({ timeout: 15_000 });
  await nextButton(page).click();
  return email;
}

test("each kid picks one of three photos, the picks go into the week, and the night says whose it is", async ({ page }) => {
  test.slow();
  const email = await atKids(page);
  await expect(onQuestion.kids(page)).toBeVisible();
  await expect(page.getByText("Question 4 of 5")).toBeVisible();
  const chosen: string[] = [];

  await go(page, "Maya’s turn");
  await expect(page.getByRole("heading", { name: "Maya, pick a dinner" })).toBeFocused();
  await expect(three(page)).toHaveCount(3);
  const names = await three(page).allTextContents();
  await page.getByRole("button", { name: `Hear ${names[1]}` }).click();
  expect(await page.evaluate(() => (window as unknown as { said: string[] }).said)).toEqual([names[1]]);
  await three(page).nth(1).click();
  await expect(picked(page)).toContainText("Maya picked");
  expect(await pickedName(page)).toBe(names[1]);

  // Pick again: the same three, in the same places.
  await go(page, "Pick again");
  expect(await three(page).allTextContents()).toEqual(names);
  await three(page).nth(0).click();
  chosen.push(await pickedName(page));

  for (const kid of ["Theo", "June"]) {
    await go(page, `${kid}’s turn`);
    await expect(page.getByRole("heading", { name: `${kid}, pick a dinner` })).toBeVisible();
    await expect(three(page)).toHaveCount(3);
    // Nobody is shown a dinner another kid has.
    for (const name of await three(page).allTextContents()) expect(chosen).not.toContain(name);
    await three(page).first().click();
    chosen.push(await pickedName(page));
  }
  await go(page, "Done");

  await expect(page.getByRole("heading", { name: "The kids have picked" })).toBeVisible();
  await expect(page.getByText("All three go into your week.")).toBeVisible();
  await nextButton(page).click();
  await planButton(page).click();

  await expect(page.getByText("All three kids’ picks are in.")).toBeVisible({ timeout: 15_000 });
  for (const [i, kid] of ["Maya", "Theo", "June"].entries()) {
    await expect(page.locator('[data-testid^="plan-night-"]').filter({ hasText: `${kid}’s pick` }).getByTestId("plan-name")).toHaveText(chosen[i]);
  }
  await page.getByRole("button", { name: /Maya’s pick.*Why this dinner/ }).click();
  await expect(page.getByRole("dialog", { name: "Why this dinner" }).getByText("Maya picked it")).toBeVisible();
  await page.keyboard.press("Escape");

  // Swap takes a pick off, and it is never said to be theirs again.
  await page.locator('[data-testid^="plan-night-"]').filter({ hasText: "June’s pick" }).getByRole("button", { name: /^Swap/ }).click();
  await expect(page.getByText("Two kids’ picks are in.")).toBeVisible();
  await expect(page.getByText("June’s pick")).toHaveCount(0);

  await page.getByRole("button", { name: "Use this week" }).click();
  await expect(page).toHaveURL(/\/week$/);
  const sb = await clientFor(email);
  const { data } = await sb.from("week_meals").select("day, picked_by, meals(name), people(name)").not("picked_by", "is", null);
  expect((data ?? []).map((r) => [(r.people as unknown as { name: string }).name, (r.meals as unknown as { name: string }).name]).sort())
    .toEqual([["Maya", chosen[0]], ["Theo", chosen[1]]].sort());

  // On the night: tonight's line on a phone, the day's row on a laptop.
  const mayas = data!.find((r) => (r.people as unknown as { name: string }).name === "Maya")!;
  await sb.from("week_meals").delete().eq("day", "sun").neq("meal_id", "00000000-0000-0000-0000-000000000000").is("picked_by", null);
  if (mayas.day !== "sun") {
    await sb.from("week_meals").delete().eq("day", "sun");
    expect((await sb.from("week_meals").update({ day: "sun" }).eq("day", mayas.day)).error).toBeNull();
  }
  await page.reload();
  await expect(page.getByTestId("tonight")).toContainText("Tonight, Maya’s pick");
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.getByTestId("day-row-sun")).toContainText("Maya’s pick");
});

test("the phone's back leaves a kid's turn, a reload keeps it, and a kid can sit the week out", async ({ page }) => {
  await atKids(page);
  await go(page, "Theo’s turn");
  await expect(three(page)).toHaveCount(3);
  await page.goBack();
  await expect(turn(page)).toHaveCount(0);
  await expect(onQuestion.kids(page)).toBeVisible();

  await go(page, "Theo’s turn");
  await three(page).first().click();
  // June goes next, then Maya; the close button leaves the turn with nothing picked.
  await go(page, "June’s turn");
  await page.reload();
  await expect(page.getByRole("heading", { name: "June, pick a dinner" })).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Close", exact: true }).last().click();
  await expect(onQuestion.kids(page)).toBeVisible();
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(onQuestion.nights(page)).toBeVisible();
});

test("too few dinners with photos: new recipes are found for the kids, and a picked one is planned", async ({ page }) => {
  test.slow();
  const asks: { want: number }[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/plan/new-recipes")) asks.push(r.postDataJSON() as { want: number });
  });
  await atKids(page, { photos: false });
  await expect(onQuestion.kids(page)).toBeVisible();
  // Nothing is looked for until a kid's turn is open.
  expect(asks).toHaveLength(0);
  await go(page, "Maya’s turn");
  await expect(three(page)).toHaveCount(3, { timeout: 30_000 });
  await three(page).first().click();
  const name = await pickedName(page);
  await page.goBack();
  await nextButton(page).click();
  await planButton(page).click();
  await expect(page.getByText("Maya’s pick is in.")).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('[data-testid^="plan-night-"]').filter({ hasText: "Maya’s pick" }).getByTestId("plan-name")).toHaveText(name);
  expect(asks).toHaveLength(1);
});

test("with cuisines picked, a kid's dinner keeps its night and the others get new recipes", async ({ page }) => {
  test.slow();
  await atKids(page, { before: async () => {
    for (const c of ["Italian", "Thai"]) await page.getByRole("list", { name: "Cuisines" }).getByRole("button", { name: c, exact: true }).click();
  } });
  await go(page, "Maya’s turn");
  await expect(three(page)).toHaveCount(3);
  await three(page).first().click();
  const name = await pickedName(page);
  await page.goBack();
  await nextButton(page).click();
  await expect(page.getByText("6 new recipes and a kid’s pick")).toBeVisible();
  await planButton(page).click();
  await expect(page.getByTestId("plan-total")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("Finding something new…")).toHaveCount(0, { timeout: 45_000 });
  const nights = page.locator('[data-testid^="plan-night-"]');
  await expect(nights).toHaveCount(7);
  await expect(nights.filter({ hasText: "Maya’s pick" }).getByTestId("plan-name")).toHaveText(name);
  await expect(page.getByText(/^6 new recipes, 2 cuisines\./)).toBeVisible();
});

test("a photo that will not load gives its place to another dinner", async ({ page }) => {
  await routeFoodImages(page, { failing: /soup|chili/ });
  await atKids(page);
  for (const kid of ["Maya", "Theo", "June"]) {
    await go(page, `${kid}’s turn`);
    await expect(three(page)).toHaveCount(3);
    await expect(turn(page).locator('[data-photo-state="ready"]')).toHaveCount(3);
    for (const name of await three(page).allTextContents()) expect(name).not.toMatch(/soup|chili/i);
    await page.goBack();
  }
});

test("a household with no kids is never asked", async ({ page }) => {
  await atKids(page, { people: [{ name: "Dad", age: 38 }, { name: "Mom", age: 39 }] });
  await expect(onQuestion.week(page)).toBeVisible();
  await expect(page.getByText("Question 4 of 4")).toBeVisible();
  await page.goto("/week/plan?step=kids");
  await expect(onQuestion.week(page)).toBeVisible({ timeout: 15_000 });
});

for (const look of ["light", "dark"] as const) {
  test(`the kids' screens at every size (${look}): big enough controls, nothing sideways`, async ({ page }, testInfo) => {
    // Four screens at six sizes, each audited and photographed: about two minutes in WebKit on GitHub.
    test.setTimeout(180_000);
    const shots = `e2e/screenshots/${testInfo.project.name}`;
    await setLook(page, look);
    await page.emulateMedia({ reducedMotion: "reduce" });
    // Two kids share a name here, so theirs are the longest titles there are.
    await atKids(page, { people: FAMILY });
    const sizes = [[360, 740], [402, 874], [820, 1180], [1194, 834], [1280, 720], [1440, 900]] as const;
    const check = async (name: string) => {
      for (const [width, height] of sizes) {
        await page.setViewportSize({ width, height });
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        expect((await audit(page)).map((p) => `${name} ${width} ${p.what}: ${p.detail}`)).toEqual([]);
        await page.screenshot({ path: `${shots}/kids-${name}-${width}-${look}.png` });
      }
    };
    await check("ask");
    await go(page, "Daughter (6)’s turn");
    await expect(turn(page).locator('[data-photo-state="ready"]')).toHaveCount(3);
    // All three fit without scrolling on a phone and up.
    await page.setViewportSize({ width: 360, height: 740 });
    expect(await turn(page).evaluate((d) => d.scrollHeight - d.clientHeight)).toBeLessThanOrEqual(0);
    await check("turn");
    await three(page).first().click();
    await check("picked");
    for (const next of ["Daughter (4)’s turn", "Son’s turn"]) {
      await go(page, next);
      await three(page).first().click();
    }
    await go(page, "Done");
    await expect(page.getByRole("heading", { name: "The kids have picked" })).toBeVisible();
    await check("all");
  });
}
