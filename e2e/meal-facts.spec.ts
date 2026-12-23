import { expect, test, type Locator, type Page } from "@playwright/test";
import { createHousehold, FAMILY } from "./helpers/household";
import { routeFoodImages } from "./helpers/fixtures";

// Requests from a worker-controlled page can skip page.route on WebKit; keep parity with the other add-meal specs.
test.use({ serviceWorkers: "block" });

test.beforeEach(async ({ page }) => {
  await routeFoodImages(page);
});

async function atLeast44(...controls: Locator[]) {
  for (const c of controls) {
    const box = (await c.boundingBox())!;
    const what = String(await c.textContent());
    expect(box.height, what).toBeGreaterThanOrEqual(43.5);
    expect(box.width, what).toBeGreaterThanOrEqual(43.5);
  }
}

async function noSidewaysScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

test("a recipe's time, method and rating show on the draft and the meal, and can be changed", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await createHousehold(page, "meal-facts");

  await page.goto("/week/add?day=tue&slot=dinner");
  await page.getByLabel(/What.s for dinner\?/).fill("tacos");
  await page.getByRole("button", { name: "Search" }).click();
  await page.getByRole("button", { name: /^Chicken tacos/ }).click();
  const draftLine = page.getByRole("region", { name: "Draft recipe" }).getByTestId("meal-facts");
  await expect(draftLine).toContainText("30 min");
  await expect(draftLine).toContainText("★ 4.7");
  // The recipe page has no Edit.
  await expect(draftLine.getByRole("button")).toHaveCount(0);
  await noSidewaysScroll(page);
  await page.getByRole("button", { name: "Add to Tuesday" }).click();
  await expect(page).toHaveURL(/\/week$/);

  await page.getByTestId("day-row-tue").getByRole("button").first().click();
  const sheet = page.getByRole("dialog", { name: "Chicken tacos" });
  const line = sheet.getByTestId("meal-facts");
  await expect(line).toContainText("30 min · Stovetop · ★ 4.7 from 1,203 ratings");
  const edit = line.getByRole("button", { name: "Edit" });
  await atLeast44(edit);
  await edit.click();

  const editor = page.getByRole("dialog", { name: "Time and how it’s cooked" });
  await expect(editor).toContainText("Chicken tacos");
  await expect(editor.getByRole("heading", { name: "Also saved with this meal" })).toBeVisible();
  await expect(editor).toContainText("2 steps and ★ 4.7 from 1,203 ratings, from Allrecipes. Only your household sees the steps.");
  const minutes = editor.getByLabel("Start to table");
  await expect(minutes).toHaveValue("30");
  await expect(editor.getByRole("button", { name: "Stovetop" })).toHaveAttribute("aria-pressed", "true");
  // Tapping the chosen one clears it.
  await editor.getByRole("button", { name: "Stovetop" }).click();
  await expect(editor.getByRole("button", { name: "Stovetop" })).toHaveAttribute("aria-pressed", "false");
  await minutes.fill("45");
  const slow = editor.getByRole("button", { name: "Slow cooker" });
  await slow.click();
  await expect(slow).toHaveAttribute("aria-pressed", "true");
  const ahead = editor.getByRole("checkbox", { name: "Can be made ahead" });
  await ahead.check();
  const save = editor.getByRole("button", { name: "Save" });
  await atLeast44(minutes, slow, editor.getByRole("button", { name: "Stovetop" }), ahead, save);
  await noSidewaysScroll(page);
  await save.click();
  await expect(editor).toBeHidden();
  await expect(line).toContainText("45 min · Slow cooker · ★ 4.7 from 1,203 ratings");

  await page.reload();
  await page.getByTestId("day-row-tue").getByRole("button").first().click();
  const again = page.getByRole("dialog", { name: "Chicken tacos" });
  await expect(again.getByTestId("meal-facts")).toContainText("45 min · Slow cooker · ★ 4.7 from 1,203 ratings");
  await again.getByTestId("meal-facts").getByRole("button", { name: "Edit" }).click();
  const reopened = page.getByRole("dialog", { name: "Time and how it’s cooked" });
  await expect(reopened.getByRole("checkbox", { name: "Can be made ahead" })).toBeChecked();
});

test("Type it myself starts a meal by hand with no call for a draft, and it survives a reload", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await createHousehold(page, "type-it");
  const draftCalls: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/meals/draft")) draftCalls.push(r.url());
  });

  await page.goto("/week/add?day=mon&slot=dinner");
  await page.getByRole("button", { name: "Paste a recipe" }).click();
  const typeIt = page.getByRole("button", { name: "Type it myself" });
  await atLeast44(typeIt);
  await typeIt.click();
  const name = page.getByLabel("What’s it called?");
  // The button that was tapped is gone; focus moves to the field in its place, and back again.
  await expect(name).toBeFocused();
  await expect(page.getByLabel("Recipe text or link")).toHaveCount(0);
  const back = page.getByRole("button", { name: "Paste a recipe" });
  await atLeast44(back);
  await back.click();
  await expect(page.getByLabel("Recipe text or link")).toBeFocused();
  await typeIt.click();
  await expect(name).toBeFocused();
  const start = page.getByRole("button", { name: "Start" });
  await expect(start).toBeDisabled();
  await name.fill("Grilled cheese");
  await atLeast44(name, start);
  await start.click();

  const page1 = page.getByRole("region", { name: "Draft recipe" });
  await expect(page1.getByRole("heading", { name: "Grilled cheese" })).toBeVisible();
  // The ingredient editor is open at once, and nothing can be added yet.
  await expect(page1.getByRole("group", { name: "Ingredient 1" })).toBeVisible();
  const add = page.getByRole("button", { name: "Add to Monday" });
  await expect(add).toBeDisabled();
  await noSidewaysScroll(page);

  await page.reload();
  await expect(page.getByRole("region", { name: "Draft recipe" }).getByRole("heading", { name: "Grilled cheese" })).toBeVisible();
  const row = page.getByRole("group", { name: "Ingredient 1" });
  await expect(row).toBeVisible();
  await row.getByLabel("Name").fill("bread");
  await row.getByLabel("Amount").fill("8");
  await row.getByLabel("Unit").fill("each");
  await page.getByRole("button", { name: "Done" }).click();
  // Typed for this family, so not scaled: 8 stays 8.
  await expect(page.getByRole("listitem").filter({ hasText: "Bread" })).toContainText("8");
  await expect(add).toBeEnabled();
  await add.click();
  await expect(page).toHaveURL(/\/week$/);

  await page.getByTestId("day-row-mon").getByRole("button").first().click();
  const sheet = page.getByRole("dialog", { name: "Grilled cheese" });
  const line = sheet.getByTestId("meal-facts");
  await expect(line).toContainText("No time saved yet");
  const addFacts = line.getByRole("button", { name: "Add" });
  await atLeast44(addFacts);
  await addFacts.click();
  const editor = page.getByRole("dialog", { name: "Time and how it’s cooked" });
  // Nothing else came from a recipe page.
  await expect(editor.getByRole("heading", { name: "Also saved with this meal" })).toHaveCount(0);
  await noSidewaysScroll(page);

  expect(draftCalls).toEqual([]);
});

test("a typed-by-hand meal gets the allergy check too, and an empty one says what it needs", async ({ page }) => {
  await createHousehold(page, "type-it-allergy", FAMILY.map((p) => (p.name === "Son" ? { ...p, allergies: ["peanuts"] } : p)));

  await page.goto("/week/add?day=wed&slot=dinner");
  await page.getByRole("button", { name: "Paste a recipe" }).click();
  await page.getByRole("button", { name: "Type it myself" }).click();
  await page.getByLabel("What’s it called?").fill("Satay noodles");
  await page.getByRole("button", { name: "Start" }).click();

  // Cancel leaves an empty list: a hint says why nothing can be added yet.
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByText("Add at least one ingredient to add this dinner.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Add to Wednesday" })).toBeDisabled();

  await page.getByRole("button", { name: "Edit ingredients" }).click();
  const row = page.getByRole("group", { name: "Ingredient 1" });
  await row.getByLabel("Name").fill("peanut butter");
  await row.getByLabel("Amount").fill("0.5");
  await row.getByLabel("Unit").fill("cup");
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByText("Add at least one ingredient to add this dinner.")).toHaveCount(0);

  const box = page.getByTestId("allergy-box");
  await expect(box).toContainText("Peanut allergy: Son");
  await expect(box).toContainText("check every label");
  await expect(page.getByRole("button", { name: "Add to Wednesday", exact: true })).toHaveCount(0);
  const anyway = page.getByRole("button", { name: "Add to Wednesday anyway" });
  await expect(anyway).toBeEnabled();
  await anyway.click();
  await expect(page).toHaveURL(/\/week$/);
});

test("rows still in the open ingredient editor can't be skipped by adding: Add waits for Done, then the allergy shows", async ({ page }) => {
  await createHousehold(page, "type-it-open-editor", FAMILY.map((p) => (p.name === "Son" ? { ...p, allergies: ["peanuts"] } : p)));

  await page.goto("/week/add?day=wed&slot=dinner");
  await page.getByRole("button", { name: "Paste a recipe" }).click();
  await page.getByRole("button", { name: "Type it myself" }).click();
  await page.getByLabel("What’s it called?").fill("Rice noodle bowl");
  await page.getByRole("button", { name: "Start" }).click();

  const row1 = page.getByRole("group", { name: "Ingredient 1" });
  await row1.getByLabel("Name").fill("rice noodles");
  await row1.getByLabel("Amount").fill("8");
  await row1.getByLabel("Unit").fill("oz");
  await page.getByRole("button", { name: "Done" }).click();
  const add = page.getByRole("button", { name: "Add to Wednesday", exact: true });
  await expect(add).toBeEnabled();
  const hint = page.getByText("Tap Done to keep your changes.");
  await expect(hint).toHaveCount(0);

  // Open the editor again and type an allergen without tapping Done: nothing can be added.
  await page.getByRole("button", { name: "Edit ingredients" }).click();
  await page.getByRole("button", { name: "+ Add ingredient" }).click();
  const row2 = page.getByRole("group", { name: "Ingredient 2" });
  await row2.getByLabel("Name").fill("peanut butter");
  await row2.getByLabel("Amount").fill("0.5");
  await row2.getByLabel("Unit").fill("cup");
  await expect(add).toBeDisabled();
  await expect(hint).toBeVisible();
  await expect(add).toHaveAccessibleDescription("Tap Done to keep your changes.");
  await expect(page.getByTestId("allergy-box")).toHaveCount(0);
  await atLeast44(add);

  // Done keeps the row: the allergy warning shows and adding goes the long way round.
  await page.getByRole("button", { name: "Done" }).click();
  await expect(hint).toHaveCount(0);
  const box = page.getByTestId("allergy-box");
  await expect(box).toContainText("Peanut allergy: Son");
  await expect(box).toContainText("check every label");
  await expect(add).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Pick a different dinner" })).toBeEnabled();
  await expect(page.getByRole("button", { name: "Add to Wednesday anyway" })).toBeEnabled();
  await noSidewaysScroll(page);
});

test("Type it myself never waits for the household; once it loads, the servings follow it", async ({ page }) => {
  await createHousehold(page, "type-it-offline");
  const people = (url: URL) => url.pathname.endsWith("/rest/v1/people");
  await page.route(people, (route) => route.fulfill({ status: 500, contentType: "application/json", body: "{}" }));

  await page.goto("/week/add?day=mon&slot=dinner");
  await expect(page.getByText("Couldn’t check allergies. Try again.")).toBeVisible();
  await page.getByRole("button", { name: "Paste a recipe" }).click();
  await page.getByRole("button", { name: "Type it myself" }).click();
  await page.getByLabel("What’s it called?").fill("Grilled cheese");
  const start = page.getByRole("button", { name: "Start" });
  await expect(start).toBeEnabled();
  await start.click();

  const draft = page.getByRole("region", { name: "Draft recipe" });
  await expect(draft.getByRole("group", { name: "Ingredient 1" })).toBeVisible();
  await expect(draft).toContainText("As written for your family");
  await expect(draft).not.toContainText("for 4 servings");
  // Nothing can be added until the allergy check can run.
  await expect(page.getByRole("button", { name: "Add to Monday" })).toBeDisabled();

  // Still waiting after a reload.
  await page.reload();
  await expect(page.getByRole("region", { name: "Draft recipe" })).toContainText("As written for your family");
  await expect(page.getByRole("region", { name: "Draft recipe" })).not.toContainText("for 4 servings");

  // The household loads: the meal is written for this family (Dad, Mom, Son 8, Daughter 6, Daughter 4 = 3.8).
  await page.unroute(people);
  // A live refetch may load the household first and take the banner (and Retry) away; either way is fine.
  await page.getByRole("button", { name: "Retry" }).click({ timeout: 3000 }).catch(() => {});
  await expect(page.getByText("Couldn’t check allergies. Try again.")).toHaveCount(0);
  const page2 = page.getByRole("region", { name: "Draft recipe" });
  await expect(page2).toContainText("As written in the recipe, for 3.8 servings");
  const row = page2.getByRole("group", { name: "Ingredient 1" });
  await row.getByLabel("Name").fill("bread");
  await row.getByLabel("Amount").fill("8");
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Bread" })).toContainText("8");
  await expect(page.getByRole("button", { name: "Add to Monday" })).toBeEnabled();

  // Set once: a reload does not change it again.
  await page.reload();
  await expect(page.getByRole("listitem").filter({ hasText: "Bread" })).toContainText("8");
});
