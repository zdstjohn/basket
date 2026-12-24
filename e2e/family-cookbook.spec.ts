import { expect, test, type Page } from "@playwright/test";
import { audit } from "./helpers/audit";
import { pinToday } from "./helpers/clock";
import { FOOD_JPG, FOOD_WIDE_JPG, routeFoodImages } from "./helpers/fixtures";
import { createHousehold, FAMILY } from "./helpers/household";

// Requests from a worker-controlled page can skip page.route on WebKit; keep parity with the other specs.
test.use({ serviceWorkers: "block" });

test.beforeEach(async ({ page }, info) => {
  test.skip(info.project.name === "android-small" && !info.title.includes("360 px"), "360 px check only");
  await routeFoodImages(page);
  await pinToday(page, "sun");
});

/** Two photos in, read, and waiting on the two lines the fake reader is not sure of. */
async function readCard(page: Page): Promise<void> {
  await page.getByTestId("card-photos").setInputFiles([FOOD_WIDE_JPG, FOOD_JPG]);
  await expect(page.getByTestId("card-page")).toHaveCount(2);
  await page.getByRole("button", { name: "Read the recipe" }).click();
  await expect(page.getByRole("heading", { name: "2 lines to check" })).toBeVisible();
}

async function answerBoth(page: Page): Promise<void> {
  await page.getByRole("radio", { name: "1 teaspoon" }).click();
  await page.getByLabel("What does the end of this line say?").fill("1 c. sharp cheddar");
}

test("a photographed card becomes a dinner: checked, saved, planned, on the list and beside the cook", async ({ page }) => {
  await createHousehold(page, "cookbook");
  await page.goto("/favorites");
  await page.getByRole("link", { name: "Photograph a recipe" }).click();
  await expect(page).toHaveURL(/\/favorites\/photograph$/);
  await expect(page.getByRole("button", { name: "Read the recipe" })).toBeDisabled();
  await readCard(page);

  // Nothing is saved while a line is in doubt.
  const save = page.getByRole("button", { name: "Save the recipe" });
  await expect(save).toBeDisabled();
  await expect(page.getByText("2 lines left to check")).toBeVisible();
  await page.getByRole("radio", { name: "1 teaspoon" }).click();
  await expect(page.getByText("1 line left to check")).toBeVisible();
  await expect(save).toBeDisabled();
  await answerBoth(page);
  await expect(save).toBeEnabled();
  await save.click();

  await expect(page).toHaveURL(/\/favorites\/recipe\?meal=/);
  const recipe = page.getByTestId("family-recipe");
  await expect(recipe).toContainText("From Grandma");
  await expect(recipe.getByRole("listitem").filter({ hasText: "cheddar" }).first()).toBeVisible();
  await page.getByRole("button", { name: "See the card" }).click();
  const card = page.getByTestId("card-sheet");
  await expect(card.locator("img").first()).toBeVisible();
  // The stored photo really loads from the private bucket.
  await expect.poll(() => card.locator("img").first().evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Add to a night" }).click();
  const sheet = page.getByRole("dialog", { name: "Add to a night" });
  await sheet.getByRole("radio", { name: /Monday/ }).click();
  await sheet.getByRole("button", { name: "Add to Monday" }).click();
  await expect(page).toHaveURL(/\/week$/);
  const pie = page.getByTestId("day-row-mon").getByRole("button", { name: /Lentil shepherd.s pie/ }).first();
  await expect(pie).toBeVisible();

  await page.goto("/list");
  await expect(page.getByTestId("list-row").filter({ hasText: /cheddar/i })).toBeVisible();

  await page.goto("/week");
  await pie.click();
  await page.getByRole("link", { name: "Start cooking" }).click();
  await expect(page).toHaveURL(/\/cook\?/);
  await page.getByRole("button", { name: "See the card" }).click();
  await expect(page.getByTestId("card-sheet")).toBeVisible();
  await page.keyboard.press("Escape");

  // Beside a side, on the one timeline, the card is still there.
  await page.goto("/week");
  await pie.click();
  await page.getByRole("button", { name: "Add a side" }).click();
  await page.getByRole("button", { name: /^Garlic bread/ }).click();
  await page.getByRole("button", { name: "Add 1 side" }).click();
  await page.getByRole("link", { name: "Start cooking" }).click();
  await expect(page).toHaveURL(/&sides=/);
  await page.getByRole("button", { name: "Start cooking" }).click();
  await page.getByRole("button", { name: "See the card" }).click();
  await expect(page.getByTestId("card-sheet")).toBeVisible();
  await page.keyboard.press("Escape");

  await page.goto("/favorites");
  await page.getByRole("button", { name: /Family recipes/ }).click();
  await expect(page.getByRole("link", { name: /Lentil shepherd.s pie/ })).toBeVisible();
});

test("started from Add a dinner, the saved recipe goes on that night", async ({ page }) => {
  await createHousehold(page, "cookbook-night");
  await page.goto("/week/add?day=wed&slot=dinner");
  await page.getByRole("link", { name: "Photograph a recipe" }).click();
  await readCard(page);
  await answerBoth(page);
  await page.getByRole("button", { name: "Save the recipe" }).click();
  await page.getByRole("button", { name: "Add to Wednesday" }).click();
  await expect(page).toHaveURL(/\/week$/);
  await expect(page.getByTestId("day-row-wed")).toContainText(/Lentil shepherd.s pie/);
});

test("it can go on next week, from its own page or from next week's Add a dinner", async ({ page }) => {
  await createHousehold(page, "cookbook-next");
  await page.getByTestId("week-switch").getByRole("link", { name: "Next week" }).click();
  await page.getByTestId("day-row-tue").getByRole("link", { name: /Add a dinner/ }).click();
  await page.getByRole("link", { name: "Photograph a recipe" }).click();
  await readCard(page);
  await answerBoth(page);
  await page.getByRole("button", { name: "Save the recipe" }).click();
  await page.getByRole("button", { name: "Add to next Tuesday" }).click();
  await expect(page).toHaveURL(/\/week\?week=/);
  await expect(page.getByTestId("day-row-tue")).toContainText(/Lentil shepherd.s pie/);

  await page.goto("/favorites");
  await page.getByRole("link", { name: /Lentil shepherd.s pie/ }).click();
  await page.getByRole("button", { name: "Add to a night" }).click();
  const sheet = page.getByRole("dialog", { name: "Add to a night" });
  await sheet.getByRole("radio", { name: "Next week" }).click();
  await expect(sheet.getByRole("radio", { name: /Tuesday/ })).toBeDisabled();
  await sheet.getByRole("radio", { name: /Thursday/ }).click();
  await sheet.getByRole("button", { name: "Add to next Thursday" }).click();
  await expect(page).toHaveURL(/\/week\?week=/);
  await expect(page.getByTestId("day-row-thu")).toContainText(/Lentil shepherd.s pie/);
});

test("an allergy shows while the recipe is still being checked", async ({ page }) => {
  await createHousehold(page, "cookbook-allergy", FAMILY.map((p, i) => (i === 4 ? { ...p, allergies: ["milk"] } : p)));
  await page.goto("/favorites/photograph");
  await readCard(page);
  await expect(page.getByText(/milk allergy/i).first()).toBeVisible();
});

test("an unreadable page is taken again, and the good one is kept", async ({ page }) => {
  await createHousehold(page, "cookbook-retake");
  let calls = 0;
  await page.route("**/api/recipes/card", (route) =>
    calls++ === 0 ? route.fulfill({ json: { ok: false, pages: [{ page: 1, problem: "blurry" }] } }) : route.fallback(),
  );
  await page.goto("/favorites/photograph");
  await page.getByTestId("card-photos").setInputFiles([FOOD_WIDE_JPG, FOOD_JPG]);
  await expect(page.getByTestId("card-page")).toHaveCount(2);
  await page.getByRole("button", { name: "Read the recipe" }).click();
  await expect(page.getByRole("heading", { name: "We couldn’t read page 2" })).toBeVisible();
  await expect(page.getByText("The other page is fine")).toBeVisible();
  await page.getByTestId("card-camera").setInputFiles(FOOD_JPG);
  await expect(page.getByTestId("card-page")).toHaveCount(2);
  await page.getByRole("button", { name: "Read the recipe" }).click();
  await expect(page.getByRole("heading", { name: "2 lines to check" })).toBeVisible();
});

test("typed by hand beside its photo when the reader is not used", async ({ page }) => {
  await createHousehold(page, "cookbook-hand");
  await page.route("**/api/recipes/card", (route) => route.fulfill({ status: 429, json: { error: "cap" } }));
  await page.goto("/favorites/photograph");
  await page.getByTestId("card-photos").setInputFiles(FOOD_JPG);
  await page.getByRole("button", { name: "Read the recipe" }).click();
  await page.getByRole("button", { name: "Type it myself" }).click();
  await expect(page.getByLabel("What’s it called?")).toBeVisible();
});

test("the cookbook screens hold together (also at 360 px)", async ({ page }) => {
  await createHousehold(page, "cookbook-audit");
  await page.goto("/favorites/photograph");
  await expect(page.getByRole("button", { name: "Take a photo" })).toBeVisible();
  expect(await audit(page)).toEqual([]);
  await readCard(page);
  expect(await audit(page)).toEqual([]);
  await answerBoth(page);
  await page.getByRole("button", { name: "Save the recipe" }).click();
  await expect(page.getByTestId("family-recipe")).toBeVisible();
  expect(await audit(page)).toEqual([]);
});
