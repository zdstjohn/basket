import { expect, test, type Page } from "@playwright/test";
import { audit } from "./helpers/audit";
import { pinToday } from "./helpers/clock";
import { seedFavorites } from "./helpers/db";
import { routeFoodImages } from "./helpers/fixtures";
import { createHousehold } from "./helpers/household";
import { setLook } from "./helpers/look";
import { countRadio, nextButton, onQuestion, planButton } from "./helpers/plan";
import { PLAN_MEALS } from "../lib/fixtures/plan";

// "What do you like?": Plan my week's first question, and the week of new recipes it makes.
test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => {
  await routeFoodImages(page);
  await pinToday(page, "sun");
});

const SHORT = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const tile = (page: Page, name: string) => page.getByRole("list", { name: "Cuisines" }).getByRole("button", { name, exact: true });
const nights = (page: Page) => page.locator('[data-testid^="plan-night-"]');
const settled = async (page: Page) => {
  await expect(page.getByRole("heading", { name: "Your week" })).toBeVisible();
  await expect(page.getByTestId("plan-total")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("Finding something new…")).toHaveCount(0, { timeout: 30_000 });
};
const names = (page: Page) => page.getByTestId("plan-name").allInnerTexts();

async function openLikes(page: Page) {
  await page.goto("/week");
  await page.getByTestId("plan-week").click();
  await expect(onQuestion.likes(page)).toBeVisible();
  await expect(nextButton(page)).toBeEnabled({ timeout: 15_000 });
}

async function toLast(page: Page) {
  await nextButton(page).click();
  await expect(onQuestion.foods(page)).toBeVisible();
  await nextButton(page).click();
  await expect(onQuestion.nights(page)).toBeVisible();
  await nextButton(page).click();
  await expect(onQuestion.week(page)).toBeVisible();
}

test("seven new recipes from the cuisines picked: a craving met, nothing left out, no cuisine two nights running, and Swap stays in them", async ({ page }) => {
  test.slow();
  const email = await createHousehold(page, "taste");
  await seedFavorites(email, PLAN_MEALS.map((meal) => ({ meal })));
  const asked: Record<string, unknown>[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/api/plan/new-recipes")) asked.push(r.postDataJSON() as Record<string, unknown>);
  });
  await openLikes(page);
  await expect(page.getByText("Nothing picked, so we’ll plan the way you usually eat.")).toBeVisible();
  for (const c of ["Italian", "Mexican", "Thai", "Indian"]) await tile(page, c).click();
  await expect(tile(page, "Thai")).toHaveAttribute("aria-pressed", "true");
  await expect(tile(page, "Greek")).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByText("Italian, Mexican, Thai and Indian")).toBeVisible();
  await page.getByRole("textbox", { name: "Add a craving" }).fill("tacos");
  await page.getByRole("button", { name: "Add a craving" }).click();
  await expect(page.getByRole("button", { name: "Remove tacos" })).toBeVisible();
  // Typed and not added: it goes in with Next.
  await page.getByRole("textbox", { name: "Leave out" }).fill("mushrooms");
  await toLast(page);

  await expect(countRadio(page, "All 7")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByText("One for each of the 7 nights you’re cooking, shared across Italian, Mexican, Thai and Indian.")).toBeVisible();
  await expect(page.getByText("7 new recipes", { exact: true })).toBeVisible();
  await planButton(page).click();
  await settled(page);

  expect(asked).toHaveLength(1);
  expect(asked[0]).toMatchObject({ want: 7, tastes: ["italian", "mexican", "thai", "indian"], cravings: ["tacos"], avoid: ["mushrooms"] });
  await expect(page.getByText("7 new recipes, 4 cuisines.")).toBeVisible();
  const labels = await nights(page).evaluateAll((els) => els.map((e) => /^\w+day, (Italian|Mexican|Thai|Indian)/.exec(e.textContent ?? "")?.[1] ?? null));
  expect(labels).toHaveLength(7);
  expect(labels).not.toContain(null);
  for (let i = 1; i < 7; i++) expect(labels[i], `${SHORT[i]} after ${SHORT[i - 1]}`).not.toBe(labels[i - 1]);
  await expect(nights(page).filter({ hasText: "You’re craving tacos" })).toHaveCount(1);
  expect((await names(page)).join()).not.toMatch(/mushroom/i);

  // Swap: the spare first, then one more looked up, always from the picks and never one already in the week.
  const seen = new Set(await names(page));
  const wed = page.getByTestId("plan-night-wed");
  for (let i = 0; i < 3; i++) {
    const before = await wed.getByTestId("plan-name").innerText();
    await wed.getByRole("button", { name: /^Swap/ }).click();
    await expect(wed.getByTestId("plan-name")).not.toHaveText(before, { timeout: 15_000 });
    const now = await wed.getByTestId("plan-name").innerText();
    expect(seen.has(now)).toBe(false);
    seen.add(now);
    await expect(wed).toContainText(/Wednesday, (Italian|Mexican|Thai|Indian)/);
  }
  expect(asked.length).toBeGreaterThan(1);
  expect(asked.at(-1)).toMatchObject({ want: 1, avoid: ["mushrooms"] });
  expect(asked.at(-1)!.tastes).toHaveLength(1);

  // A reload keeps the draft; the picks are there next time, and the whole week goes in.
  const kept = await names(page);
  await page.reload();
  await settled(page);
  expect(await names(page)).toEqual(kept);
  await page.getByRole("button", { name: "Use this week" }).click();
  await expect(page).toHaveURL(/\/week$/);
  await expect(page.getByTestId("plan-added")).toContainText("Added 7 dinners.");
});

test("the cuisines are remembered, fewer new ones can be asked for, and a dinner left out this week is not planned", async ({ page }) => {
  test.slow();
  const email = await createHousehold(page, "taste");
  await seedFavorites(email, PLAN_MEALS.map((meal) => ({ meal })));
  await openLikes(page);
  await tile(page, "Mexican").click();
  await page.reload();
  await expect(tile(page, "Mexican")).toHaveAttribute("aria-pressed", "true");
  await expect(nextButton(page)).toBeEnabled({ timeout: 15_000 });
  await page.getByRole("textbox", { name: "Leave out" }).fill("jambalaya, ratatouille");
  await page.getByRole("button", { name: "Leave out" }).click();
  await toLast(page);
  await countRadio(page, "2").click();
  await expect(page.getByText("7 dinners", { exact: true })).toBeVisible();
  await planButton(page).click();
  await settled(page);
  await expect(nights(page).filter({ hasText: /day, Mexican/ })).toHaveCount(2);
  expect((await names(page)).join()).not.toMatch(/jambalaya|ratatouille/i);
});

test("too few found for every night: it says how many, the rest are their own, and Look again asks again", async ({ page }) => {
  test.slow();
  const email = await createHousehold(page, "taste");
  await seedFavorites(email, PLAN_MEALS.map((meal) => ({ meal })));
  await openLikes(page);
  await tile(page, "Thai").click();
  await toLast(page);
  await planButton(page).click();
  await settled(page);
  // The stand-in search knows four Thai dinners.
  await expect(page.getByText(/^We found 4 new recipes this time\. The other \d dinners are ones you already like\.$/)).toBeVisible();
  await expect(page.getByText("4 new recipes, Thai.")).toBeVisible();
  const again = page.waitForRequest((r) => r.url().endsWith("/api/plan/new-recipes"));
  await page.getByRole("button", { name: "Look again" }).click();
  await again;
  await settled(page);
});

for (const look of ["light", "dark"] as const) {
  for (const [device, width, height] of [["small phone", 360, 780], ["iPad", 820, 1180], ["laptop", 1280, 800]] as const) {
    test(`the picks and their week on a ${device} (${look}): big enough controls, nothing sideways`, async ({ page }, testInfo) => {
      test.slow();
      await setLook(page, look);
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.setViewportSize({ width, height });
      const email = await createHousehold(page, "taste");
      await seedFavorites(email, PLAN_MEALS.map((meal) => ({ meal })));
      const check = async (name: string) => {
        await page.evaluate(() => document.fonts.ready);
        expect((await audit(page)).map((p) => `${name} ${p.what}: ${p.detail}`)).toEqual([]);
        await page.screenshot({ path: `e2e/screenshots/${testInfo.project.name}/taste-${name}-${width}-${look}.png`, fullPage: true });
      };
      await openLikes(page);
      for (const c of ["Italian", "Mexican", "Thai", "Indian"]) await tile(page, c).click();
      await page.getByRole("textbox", { name: "Add a craving" }).fill("noodles, tacos");
      await page.getByRole("button", { name: "Add a craving" }).click();
      await page.getByRole("textbox", { name: "Leave out" }).fill("mushrooms");
      await page.getByRole("button", { name: "Leave out" }).click();
      await expect(page.locator("[data-split] img")).toBeVisible({ visible: device === "laptop" });
      for (const img of await page.getByRole("list", { name: "Cuisines" }).locator("img").all()) await img.scrollIntoViewIfNeeded();
      await page.evaluate(() => window.scrollTo(0, 0));
      await expect(page.locator('[data-photo-state="loading"]')).toHaveCount(device === "laptop" ? 0 : 1); // the laptop's page, unseen here
      await check("likes");
      await toLast(page);
      await check("week");
      await planButton(page).click();
      await settled(page);
      await check("plan");
    });
  }
}

test("tapping Next twice before the next question shows goes one question on, and one Back returns", async ({ page }) => {
  await createHousehold(page, "taste-twice");
  await openLikes(page);
  await nextButton(page).evaluate((b: HTMLButtonElement) => {
    b.click();
    b.click();
  });
  await expect(onQuestion.foods(page)).toBeVisible();
  await page.goBack();
  await expect(onQuestion.likes(page)).toBeVisible();
});
