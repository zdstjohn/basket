import { expect, test, type Page } from "@playwright/test";
import { createHousehold } from "./helpers/household";
import { routeFoodImages } from "./helpers/fixtures";
import { addFromSearch } from "./helpers/flows-a";
import { openHousehold, unfold } from "./helpers/open-household";
import { pinToday } from "./helpers/clock";

test.use({ serviceWorkers: "block" });

/** Which side of the dinner's page Back and Save are on, once the page has come to rest. */
async function sides(page: Page): Promise<string> {
  await page.goto("/week");
  await page.getByRole("button", { name: /Chicken tacos/ }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Close" })).toBeVisible();
  await dialog.evaluate((d) => Promise.all(d.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => undefined))));
  const back = (await dialog.getByRole("button", { name: "Close" }).boundingBox())!;
  const save = (await dialog.getByRole("button", { name: /Save as a favorite|Remove from favorites/ }).boundingBox())!;
  expect(Math.round(back.y)).toBe(Math.round(save.y));
  return back.x > save.x ? "back on the right" : "back on the left";
}

test("Back is on the side of the hand that holds the phone, and the choice sticks", async ({ page }) => {
  await routeFoodImages(page);
  await pinToday(page, "sun");
  await createHousehold(page, "hand");
  await addFromSearch(page, { day: "thu", query: "tacos", pick: "Chicken tacos · Allrecipes" });
  expect(await sides(page)).toBe("back on the right");
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await openHousehold(page);
  await page.getByRole("radio", { name: "Left-handed" }).check();
  await page.reload();
  await unfold(page);
  await expect(page.getByRole("radio", { name: "Left-handed" })).toBeChecked();
  expect(await sides(page)).toBe("back on the left");
});
