import { expect, test, type Page } from "@playwright/test";
import { signInAs, uniqueEmail } from "./helpers/auth";
import { createHousehold } from "./helpers/household";
import { routeFoodImages } from "./helpers/fixtures";

// On a slow phone the page is on screen before its scripts run, and a person types into it. What they typed must
// still be there once the page wakes up, and the buttons that depend on it must see it.

// A worker-controlled page would serve the scripts from its cache and skip the hold below.
test.use({ serviceWorkers: "block" });

/** Holds every script until `release` is called, so the page is server HTML only, as on a slow connection. */
async function holdScripts(page: Page): Promise<() => Promise<void>> {
  let open!: () => void;
  const gate = new Promise<void>((r) => (open = r));
  await page.route(/\/_next\/static\/chunks\/.+\.js(\?|$)/, async (route) => {
    await gate;
    await route.continue();
  });
  return async () => {
    open();
    // React marks each element it has taken over; wait until the page's fields are live.
    await page.waitForFunction(() => {
      const fields = [...document.querySelectorAll("input, textarea")];
      return fields.length > 0 && fields.every((el) => Object.keys(el).some((k) => k.startsWith("__reactFiber")));
    });
  };
}

/** True while no field has been taken over by React yet. */
const notHydrated = (page: Page) =>
  page.evaluate(() => [...document.querySelectorAll("input, textarea")].every((el) => !Object.keys(el).some((k) => k.startsWith("__reactFiber"))));

test("a dinner typed before the page wakes up is kept, and Search can use it", async ({ page }) => {
  await routeFoodImages(page);
  await createHousehold(page, "early-search");
  const release = await holdScripts(page);
  await page.goto("/week/add?day=thu&slot=dinner", { waitUntil: "domcontentloaded" });
  const field = page.getByLabel("What’s for dinner?");
  await field.fill("tacos");
  expect(await notHydrated(page)).toBe(true);
  await release();

  await expect(field).toHaveValue("tacos");
  const search = page.getByRole("button", { name: "Search" });
  await expect(search).toBeEnabled();
  await search.click();
  await expect(page.getByRole("button", { name: /^Chicken tacos · Allrecipes/ })).toBeVisible();
  await expect(field).toHaveValue("tacos");
});

test("an email typed before the sign-in page wakes up is the one the link goes to", async ({ page }) => {
  const email = uniqueEmail("early-login");
  const release = await holdScripts(page);
  await page.goto("/login", { waitUntil: "domcontentloaded" });
  await page.getByLabel("Email").fill(email);
  expect(await notHydrated(page)).toBe(true);
  await release();

  await expect(page.getByLabel("Email")).toHaveValue(email);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByText("Check your email")).toBeVisible();
  await expect(page.getByText(email)).toBeVisible();
});

test("a household name typed before onboarding wakes up survives the next tap", async ({ page }) => {
  await signInAs(page, uniqueEmail("early-onboarding"));
  const release = await holdScripts(page);
  await page.goto("/onboarding", { waitUntil: "domcontentloaded" });
  await page.getByLabel("Household name").fill("The Smiths");
  expect(await notHydrated(page)).toBe(true);
  await release();

  // Typing in the next field renders the form again: the name must still be there afterwards.
  await page.getByRole("group", { name: "Person 1" }).getByLabel("Name").fill("Dad");
  await expect(page.getByLabel("Household name")).toHaveValue("The Smiths");
  await expect(page.getByRole("group", { name: "Person 1" }).getByLabel("Name")).toHaveValue("Dad");
});
