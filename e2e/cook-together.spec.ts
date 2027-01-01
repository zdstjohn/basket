import { expect, test, type Page } from "@playwright/test";
import { audit } from "./helpers/audit";
import { dinnerDate, weekStartFor } from "../lib/domain/weeks";
import { tacos } from "../lib/fixtures/tacos";
import { noonLosAngeles } from "./helpers/clock";
import { clientFor, planMeal, seedFavorites } from "./helpers/db";
import { routeFoodImages } from "./helpers/fixtures";
import { pinToday } from "./helpers/clock";
import { createHousehold } from "./helpers/household";
import { setLook } from "./helpers/look";
import { nightOf } from "./helpers/week";

// Sides beside a dinner, and the timeline that finishes them together.
test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => {
  await routeFoodImages(page, { wide: /wide/ });
  await pinToday(page, "sun");
});

const HOUR = 3_600_000;
const SHOTS = process.env.SHOTS_DIR;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
};

const BAKE = ["Preheat the oven to 375°F. Slice the vegetables and layer them in a dish.", "Bake for 40 minutes, until the top is golden.", "Rest 5 minutes, then serve."];
const PILAF = ["Bring the quinoa to a boil in the broth, then simmer 15 minutes with the lid on.", "Cook the broccolini in olive oil for 7 minutes, stirring often.", "Toss everything together."];

/** Four in the afternoon this Sunday: dinner is at six. */
async function household(page: Page, label: string, at = 4): Promise<string> {
  const sunday = dinnerDate(weekStartFor(new Date(), "sun", "America/Los_Angeles"), "sun");
  await page.clock.install({ time: new Date(noonLosAngeles(sunday).getTime() + at * HOUR) });
  const email = await createHousehold(page, label);
  const line = (canonical: string, amount: number, unit: string) => ({ canonical, amount, unit, role: "produce" as const });
  const plain = { ...tacos, vegSwap: null, everyoneVegetarian: true };
  const ids = await seedFavorites(email, [
    { meal: { ...plain, id: "rat", name: "Ratatouille with Brie", ingredients: [line("zucchini", 2, "each"), line("eggplant", 1, "each")] } as never, minutes: 60, method: "oven", steps: BAKE },
    { meal: { ...plain, id: "pil", name: "Broccolini quinoa pilaf", ingredients: [line("broccolini", 2, "each"), line("quinoa", 1, "cup")] } as never, minutes: 35, method: "stovetop", steps: PILAF },
  ]);
  const sb = await clientFor(email);
  for (const [name, id] of Object.entries(ids)) {
    const { error } = await sb.from("meals").update({ photo_url: `https://images.example.test/wide-${name.split(" ")[0]}.jpg`, photo_width: 1200 }).eq("id", id);
    if (error) throw new Error(error.message);
  }
  await planMeal(email, ids["Ratatouille with Brie"], "mon");
  await page.goto("/week");
  return email;
}

async function addTwoSides(page: Page): Promise<void> {
  await nightOf(page, "mon").getByRole("button", { name: /Ratatouille/ }).first().click();
  const sheet = page.getByRole("dialog", { name: "Ratatouille with Brie", exact: true });
  await sheet.getByRole("button", { name: "Add a side" }).click();
  await page.getByRole("button", { name: /^Garlic bread, 15 min, same oven heat/ }).click();
  await page.getByRole("button", { name: /^Broccolini quinoa pilaf/ }).click();
  await shot(page, "2-add-a-side");
  await page.getByRole("button", { name: "Add 2 sides" }).click();
  await expect(sheet.getByTestId("sides-start")).toHaveText(/^Start at \d:\d\d, and all three are ready at 6:00\.$/);
}

test("a dinner takes sides: they show on the week, go on the list, and come off again", async ({ page }) => {
  await household(page, "sides");
  await addTwoSides(page);
  const sheet = page.getByRole("dialog", { name: "Ratatouille with Brie", exact: true });
  await sheet.getByTestId("sides").scrollIntoViewIfNeeded();
  await shot(page, "1-dinner");
  expect(await audit(page)).toEqual([]);
  await page.goto("/week");
  await expect(nightOf(page, "mon")).toContainText("with garlic bread and broccolini quinoa pilaf");
  await shot(page, "0-week");

  await page.goto("/list");
  const row = (food: string) => page.getByTestId("list-row").filter({ hasText: food });
  await expect(row("quinoa").first()).toBeVisible();
  await expect(row("french bread").first()).toBeVisible();

  await page.goto("/week");
  await nightOf(page, "mon").getByRole("button", { name: /Ratatouille/ }).first().click();
  await sheet.getByRole("button", { name: "Take off Garlic bread" }).click();
  await expect(sheet.getByTestId("sides-start")).toContainText("both are ready at 6:00");
  await expect(sheet.getByRole("button", { name: "Take off Garlic bread" })).toHaveCount(0);
});

test("a search for a side puts it beside the dinner and leaves the dinner alone", async ({ page }) => {
  await household(page, "side-search");
  await nightOf(page, "mon").getByRole("button", { name: /Ratatouille/ }).first().click();
  await page.getByRole("button", { name: "Add a side" }).click();
  await page.getByRole("searchbox", { name: "Find a side" }).fill("tacos");
  await page.getByRole("link", { name: "Search recipes for “tacos”" }).click();
  await expect(page.getByRole("heading", { name: "What goes with it?" })).toBeVisible();
  await page.getByRole("button", { name: /Chicken tacos/ }).first().click();
  await page.getByRole("button", { name: /^Add to/ }).first().click();
  await expect(page).toHaveURL(/\/week$/);
  await expect(nightOf(page, "mon")).toContainText("Ratatouille with Brie");
  await expect(nightOf(page, "mon")).toContainText("with chicken tacos");
});

test("one timeline: start, wait, step across dishes, run late, and pick up after a reload", async ({ page }) => {
  await household(page, "together");
  await addTwoSides(page);
  await page.getByRole("link", { name: "Start cooking" }).click();
  await expect(page).toHaveURL(/\/cook\?meal=[0-9a-f-]+&night=[0-9a-f-]+&sides=[0-9a-f-]+,[0-9a-f-]+&at=18:00$/);
  await expect(page.getByRole("heading", { name: "Dinner at 6:00" })).toBeVisible();
  await expect(page.getByText(/Start by 4:\d\d\.|Start by 5:\d\d\./)).toBeVisible();
  expect(await page.getByTestId("timeline-step").count()).toBeGreaterThan(6);
  await shot(page, "3-timeline");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/3-timeline-full.png`, fullPage: true });
  expect(await audit(page)).toEqual([]);

  await page.getByRole("button", { name: "Start cooking" }).click();
  await expect(page.getByTestId("free-until")).toBeVisible();
  await expect(page.getByText(/^Step 1 of \d+/)).toBeVisible();

  // On time: an hour and a bit in, dinner has not moved.
  const at = async () => /(\d):(\d\d)/.exec((await page.getByTestId("free-until").textContent()) ?? "");
  const m = await at();
  const wait = (Number(m?.[1]) - 4) * 60 + Number(m?.[2]);
  await page.clock.fastForward(wait * 60_000);
  await expect(page.getByTestId("free-until")).toHaveCount(0);
  await expect(page.getByTestId("behind")).toHaveCount(0);

  // Straight on until something cooks by itself.
  for (let i = 0; i < 8 && !(await page.getByTestId("also-cooking").filter({ hasText: "In the oven" }).count()); i++) await page.getByRole("button", { name: "Next step" }).click();
  await expect(page.getByTestId("also-cooking")).toContainText(/until \d:\d\d/);
  await expect(page.getByTestId("next-up")).toContainText("Next, at");
  await shot(page, "4-cooking");
  expect(await audit(page)).toEqual([]);

  // An hour and a half late on this one: the rest moves, and it says so.
  const step = await page.getByTestId("cook-step").textContent();
  await page.clock.fastForward(95 * 60_000);
  await expect(page.getByTestId("behind")).toBeVisible();
  await expect(page.getByTestId("cook-step")).toHaveText(step as string);
  await page.getByRole("button", { name: "Timeline", exact: true }).click();
  await expect(page.getByTestId("behind")).toContainText("The rest moved, so it still finishes together.");
  await expect(page.getByRole("heading", { name: "Dinner at 6:00" })).toHaveCount(0);
  await shot(page, "5-late");

  await page.reload();
  await expect(page.getByTestId("cook-step")).toHaveText(step as string);

  // To the end.
  const next = page.getByRole("button", { name: "Next step" });
  for (let i = 0; i < 15 && (await next.count()) > 0; i++) await next.click();
  await shot(page, "6-end");
  await page.getByRole("button", { name: "Done cooking" }).click();
  const stop = page.getByRole("button", { name: /^Leave and stop/ });
  if (await stop.count()) await stop.click();
  await expect(page).toHaveURL(/\/week$/);
});

test("opened after dinner time, it says the earliest it can be, and the time can change", async ({ page }) => {
  await household(page, "together-late", 6);
  await addTwoSides(page);
  await page.getByRole("link", { name: "Start cooking" }).click();
  await expect(page.getByText("6:00 is too soon for all of this.", { exact: false })).toBeVisible();
  await expect(page.getByText(/Start now\./)).toBeVisible();
  await page.getByRole("button", { name: "Change time" }).click();
  await page.getByLabel("Everything ready at").selectOption({ label: "8:00 pm" });
  await shot(page, "7-change-time");
  await page.getByRole("button", { name: "Use this time" }).click();
  await expect(page.getByRole("heading", { name: "Dinner at 8:00" })).toBeVisible();
});

test("iPad on its side and laptop: the chart, and the step between its ingredients and the other dishes", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await setLook(page, "dark");
  await household(page, "together-wide", 5.2);
  await addTwoSides(page);
  await shot(page, "w1-dinner");
  await page.getByRole("link", { name: "Start cooking" }).click();
  await expect(page.getByTestId("gantt")).toBeVisible();
  await expect(page.getByTestId("lanes")).toHaveCount(0);
  await shot(page, "w3-timeline");
  expect(await audit(page)).toEqual([]);
  await page.getByRole("button", { name: "Start cooking" }).click();
  for (let i = 0; i < 8 && !(await page.getByTestId("also-cooking").filter({ hasText: "In the oven" }).count()); i++) {
    await page.clock.fastForward(3 * 60_000);
    await page.getByRole("button", { name: "Next step" }).click();
  }
  await expect(page.getByTestId("gantt")).toBeVisible();
  await shot(page, "w4-cooking");
  expect(await audit(page)).toEqual([]);
});
