import { expect, type Locator, type Page } from "@playwright/test";
import { openHousehold } from "./open-household";
import { clientFor } from "./db";
import { getMyHousehold } from "../../lib/db/queries/household";
import { saveBasic } from "../../lib/db/queries/basics";
import type { Pick } from "../../lib/domain/basics";
import type { Day } from "../../lib/domain/weeks";

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Opens a row of Household's "Breakfasts and lunches" section (by the words in its title) and returns its editor sheet. */
export async function openBasic(page: Page, rowName: string): Promise<Locator> {
  if (!/\/household$/.test(page.url())) await openHousehold(page);
  const section = page.getByTestId("basics-section");
  await section.getByTestId("basics-row").filter({ hasText: rowName }).click();
  const sheet = page.getByRole("dialog", { name: rowName });
  await expect(sheet).toBeVisible();
  return sheet;
}

/** The chip with this name inside a group of the open editor ("Mains", "Sides", "Snacks", "Breakfasts"). A chip with an allergy warning reads "<name>, allergy warning". */
export function pickChip(page: Page, group: string, name: string): Locator {
  return page
    .getByRole("group", { name: group, exact: true })
    .getByRole("button", { name: new RegExp(`^${escape(name)}(, allergy warning)?$`) });
}

/** Presses the chip (it toggles). */
export async function pick(page: Page, group: string, name: string): Promise<void> {
  await pickChip(page, group, name).click();
}

/** How much of a food one shopping-list row asks for, as the list shows it ("6 oz"). */
export async function listAmount(page: Page, food: string): Promise<string> {
  const row = page.getByTestId("list-row").filter({ hasText: food }).first();
  await expect(row).toBeVisible();
  return row.getByTestId("row-need").innerText();
}

export const listRow = (page: Page, food: string): Locator => page.getByTestId("list-row").filter({ hasText: food });

/** Opens the list by address and waits for its heading. */
export async function gotoList(page: Page): Promise<void> {
  await page.goto("/list");
  await expect(page.getByRole("heading", { name: "Shopping list" })).toBeVisible();
}

/** Saves a child's lunchbox straight in the database, as the editor would. Returns the person's id. */
export async function seedLunchbox(email: string, who: string, picks: Pick[], days: Day[] = ["mon", "tue", "wed", "thu", "fri"]): Promise<string> {
  const sb = await clientFor(email);
  const household = (await getMyHousehold(sb))!;
  const { data, error } = await sb.from("people").select("id, name").eq("household_id", household.id).eq("name", who);
  if (error) throw new Error(error.message);
  const person = data?.[0];
  if (!person) throw new Error(`No one called ${who}`);
  await saveBasic(sb, household.id, { slot: "lunch", personId: person.id, days, picks });
  return person.id;
}

/** Every control in the list is at least 44 x 44. */
export async function expectBig(controls: Locator[]): Promise<void> {
  for (const c of controls) {
    await expect(c.first()).toBeVisible(); // a count does not wait for the screen
    const n = await c.count();
    for (let i = 0; i < n; i++) {
      const box = await c.nth(i).boundingBox();
      expect(box, "a control has a box").not.toBeNull();
      expect(box!.width).toBeGreaterThanOrEqual(43.5);
      expect(box!.height).toBeGreaterThanOrEqual(43.5);
    }
  }
}
