import { expect, test, type Page } from "@playwright/test";
import { createHousehold } from "./helpers/household";
import { waitForWorkerReady } from "./helpers/worker";

// Offline stage 0: the first open with a signal keeps every screen, and "saved" is only shown when that is true.
// The worker is real here, as in pwa.spec.ts and cook.spec.ts, so this runs in Chromium only.
test.describe("first install keeps every screen", () => {
  test.use({ serviceWorkers: "allow" });
  test.skip(({ browserName }) => browserName !== "chromium", "service worker check runs in Chromium");

  const savedLine = (page: Page) => page.getByTestId("offline-saved");

  test("screens never visited open with no signal", async ({ page, context }) => {
    await createHousehold(page, "offline-install");
    await waitForWorkerReady(page);
    await page.goto("/household");
    await expect(savedLine(page)).toHaveText("Saved for offline · all screens", { timeout: 30_000 });

    await context.setOffline(true);
    // Never opened online in this test: each comes from the kept copy and comes alive (its screen renders).
    await page.goto("/list");
    await expect(page).toHaveURL(/\/list$/);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.goto("/cook");
    await expect(page).toHaveURL(/\/cook$/);
    await expect(page.locator("main, [data-testid='cook']").first()).toBeVisible();
    // This week cannot load its data offline until stage 1: it opens the kept list instead.
    await page.goto("/week");
    await expect(page).toHaveURL(/\/list$/);
    // A tab tap with no signal is a full load the worker answers, not a hung request.
    await page.getByRole("link", { name: "Favorites" }).click();
    await expect(page).toHaveURL(/\/list$/);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    const kept = await page.evaluate(async () =>
      (await (await caches.open("basket-offline-v1")).keys()).map((r) => new URL(r.url).pathname).filter((p) => p.startsWith("/__offline/")),
    );
    expect(kept.sort()).toEqual(["/__offline/cook.json", "/__offline/favorites.json", "/__offline/list.json", "/__offline/week.json", "/__offline/week/add.json"]);
  });

  test("a file that fails to save keeps the mark at saving, and the retry finishes it", async ({ page, context }) => {
    let block = true;
    let blocked = 0;
    // context.route also sees the worker's own requests.
    await context.route(/\/_next\/static\/.*\.css$/, (route) => {
      if (!block) return route.continue();
      blocked++;
      return route.abort();
    });
    await createHousehold(page, "offline-retry");
    await waitForWorkerReady(page);
    await page.goto("/household");
    await expect(savedLine(page)).toHaveText(/^Saving for offline… \d+ of \d+$/, { timeout: 30_000 });
    expect(blocked).toBeGreaterThan(0);
    await expect(savedLine(page)).not.toHaveText(/Saved/, { timeout: 3_000 });

    block = false;
    // The next ask is 5 to 10 s after the failed one.
    await expect(savedLine(page)).toHaveText("Saved for offline · all screens", { timeout: 45_000 });
  });

  test("after signing out, no signal shows nothing of the old household", async ({ page, context }) => {
    await createHousehold(page, "offline-signout");
    await waitForWorkerReady(page);
    await page.goto("/household");
    await expect(savedLine(page)).toHaveText("Saved for offline · all screens", { timeout: 30_000 });
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login/);
    const left = await page.evaluate(async () =>
      (await caches.keys()).length ? (await (await caches.open("basket-offline-v1")).keys()).map((r) => new URL(r.url).pathname) : [],
    );
    expect(left.filter((p) => !p.startsWith("/_next/static/"))).toEqual([]);
  });
});
