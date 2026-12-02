import { expect, test, type Locator, type Page } from "@playwright/test";
import { clientFor, seedFavorites } from "./helpers/db";
import { routeFoodImages } from "./helpers/fixtures";
import { createHousehold } from "./helpers/household";
import { chooseStore as chooseFredMeyer, openReview, planTacos } from "./helpers/fred-meyer";
import { runBasketCheck, SALE_STORE, useStore } from "./helpers/sales";
import { jambalaya, pilaf } from "../lib/fixtures/plan";

// QFC end to end. Runs on the fakes only (KROGER_FAKE=1): nothing real is ever reached,
// no cart is ever sent.
test.use({ serviceWorkers: "block" });

const INSTACART_STAND_IN = "https://customers.dev.instacart.tools/**";

test.beforeEach(async ({ page, context }) => {
  await routeFoodImages(page);
  // The fake link opens a page that does not exist locally: a stand-in answers it. Anything else Instacart's is refused.
  await context.route(INSTACART_STAND_IN, (r) => r.fulfill({ status: 200, contentType: "text/html", body: "Instacart stand-in" }));
  await context.route(/instacart\.com/, (r) => r.abort());
});

const stores = (page: Page) => page.getByRole("region", { name: "Stores and settings" });
const tabs = (page: Page) => page.getByRole("tablist", { name: "Stores" });
const tab = (page: Page, name: RegExp) => tabs(page).getByRole("tab", { name });
const row = (page: Page, name: string): Locator => page.getByTestId("list-row").filter({ hasText: name });
const CANT_SEND = "Basket can’t send to a QFC cart yet. Shop this list in the QFC app or at the store.";

/** Picks the Tacoma Proctor QFC (fixture store 01400376) by ZIP, in Household. Works from a fresh household or after another store. */
async function chooseQfc(page: Page): Promise<void> {
  await page.waitForURL(/\/(household|week|list)/);
  if (!/\/household$/.test(page.url())) await page.goto("/household");
  const s = stores(page);
  await s.getByRole("button", { name: /^(Choose store|Change)$/ }).click();
  await s.getByLabel("ZIP code").fill("98402");
  await s.getByRole("button", { name: "Search" }).click();
  await s.getByRole("button", { name: /QFC - Tacoma Proctor/ }).click();
  await expect(s.getByText("Your QFC", { exact: true })).toBeVisible();
  await expect(s.getByText("Tacoma Proctor", { exact: true })).toBeVisible();
}

/** Picks the Tacoma-Stevens Fred Meyer, from a fresh household or after another store. */
async function chooseFred(page: Page): Promise<void> {
  await page.waitForURL(/\/household$/);
  if (!/\/household$/.test(page.url())) await page.goto("/household");
  const s = stores(page);
  await s.getByRole("button", { name: /^(Choose store|Change)$/ }).click();
  await s.getByLabel("ZIP code").fill("98402");
  await s.getByRole("button", { name: "Search" }).click();
  await s.getByRole("button", { name: /Fred Meyer - Tacoma-Stevens/ }).click();
  await expect(s.getByText("Your Fred Meyer", { exact: true })).toBeVisible();
}

async function connectKroger(page: Page): Promise<void> {
  await page.goto("/api/kroger/connect?next=/household");
  await expect(page).toHaveURL(/\/household/);
  await expect(stores(page).getByText("Connected", { exact: true })).toBeVisible();
}

async function sendRows(email: string) {
  const sb = await clientFor(email);
  const { data, error } = await sb.from("cart_sends").select("status");
  expect(error).toBeNull();
  return data ?? [];
}

// ---------------------------------------------------------------------------------------------------------------
// QFC

test("QFC: picked by ZIP, named everywhere, no cart send", async ({ page }, testInfo) => {
  const shots = `e2e/screenshots/${testInfo.project.name}`;
  const email = await createHousehold(page, "qfc");

  // Household: the row, with no account row (this household was never connected).
  await page.goto("/household");
  await expect(stores(page).getByText("Fred Meyer or QFC")).toBeVisible();
  await chooseQfc(page);
  await expect(stores(page).getByText("QFC account")).toHaveCount(0);
  await expect(stores(page).getByText("Fred Meyer account")).toHaveCount(0);
  await expect(page.getByText("Fred Meyer", { exact: false })).toHaveCount(0);
  await page.reload();
  await expect(stores(page).getByText("Your QFC", { exact: true })).toBeVisible();

  // The list: the first tab, the row's price, the fixed line and no review.
  await planTacos(page);
  await page.goto("/list");
  await expect(tab(page, /^QFC/).first()).toHaveAttribute("aria-selected", "true");
  await expect(tabs(page).getByRole("tab").first()).toHaveText(/^QFC/);
  // A QFC row is a real QFC product, or says "No QFC match yet": the store's name is on every row, never Fred Meyer's.
  await expect(row(page, "Boneless chicken thighs").getByText("Heritage Farm Boneless Skinless Chicken Thighs")).toBeVisible();
  await expect(row(page, "Corn tortillas")).toContainText("No QFC match yet");
  await expect(page.getByRole("link", { name: /Review and send/ })).toHaveCount(0);
  await expect(page.getByText(CANT_SEND, { exact: true })).toBeVisible();
  await expect(page.getByText("Fred Meyer")).toHaveCount(0);
  await page.screenshot({ path: `${shots}/more-stores-qfc-list.png` });

  // The review screen is closed to a store that cannot send.
  await page.goto("/list/review");
  await expect(page).toHaveURL(/\/list$/);

  // A cart post is refused, and nothing is written.
  const res = await page.request.post("/api/kroger/cart", { data: { weekId: "00000000-0000-4000-8000-000000000000", lines: [] } });
  expect(res.status()).toBe(409);
  expect(await res.json()).toEqual({ error: "no_store", reason: "store_cannot_send" });
  expect(await sendRows(email)).toHaveLength(0);

  // Not connected: the connect route does not start a sign-in. It sends the person back to Household.
  const connect = await page.request.get("/api/kroger/connect?next=/household", { maxRedirects: 0 });
  expect(connect.status()).toBe(303);
  expect(new URL(connect.headers()["location"]).pathname).toBe("/household");
});

test("QFC: connected as Fred Meyer, then switched to QFC, can still disconnect", async ({ page }) => {
  const email = await createHousehold(page, "qfcconn");
  await chooseFredMeyer(page);
  // Fred Meyer first: the account row names Fred Meyer and offers Connect.
  await expect(stores(page).getByText("Fred Meyer account")).toBeVisible();
  await expect(stores(page).getByText("You’ll sign in on Fred Meyer’s own page. Basket never sees your password.")).toBeVisible();
  await expect(stores(page).getByRole("link", { name: "Connect" })).toBeVisible();
  await connectKroger(page);
  await expect(stores(page).getByText("Fred Meyer account")).toBeVisible();

  await chooseQfc(page);
  const account = stores(page).getByText("QFC account");
  await expect(account).toBeVisible();
  await expect(stores(page).getByText("Fred Meyer account")).toHaveCount(0);
  await expect(stores(page).getByText("Connected", { exact: true })).toBeVisible();
  await expect(stores(page).getByRole("link", { name: "Connect" })).toHaveCount(0);

  // The list still cannot send, and the review screen stays closed.
  await planTacos(page);
  await page.goto("/list");
  await expect(page.getByText(CANT_SEND, { exact: true })).toBeVisible();
  await page.goto("/list/review");
  await expect(page).toHaveURL(/\/list$/);
  expect(await sendRows(email)).toHaveLength(0);

  await page.goto("/household");
  await stores(page).getByRole("button", { name: "Disconnect" }).click();
  await expect(stores(page).getByText("QFC account")).toHaveCount(0);
  await expect(stores(page).getByRole("button", { name: "Disconnect" })).toHaveCount(0);
  await page.reload();
  await expect(stores(page).getByText("QFC account")).toHaveCount(0);
  await expect(stores(page).getByText("Your QFC", { exact: true })).toBeVisible();
});

test("QFC: sales and Plan my week say QFC", async ({ page, request }) => {
  const email = await createHousehold(page, "qfcsales");
  await seedFavorites(email, [jambalaya, pilaf].map((meal) => ({ meal })));
  // The fake's one sale store, under a QFC name: only the chain word differs from the Fred Meyer sales tests.
  await useStore(email, { id: SALE_STORE.id, name: "QFC - Tacoma-Sprague" });
  expect(await runBasketCheck(request)).toEqual({ stopped: "none_due" });

  await page.goto("/week/sales");
  await expect(page.getByRole("heading", { name: "On sale this week" })).toBeVisible();
  await expect(page.getByText(/^QFC · Tacoma-Sprague · prices checked /)).toBeVisible();
  await expect(page.getByText("Fred Meyer")).toHaveCount(0);

  await page.goto("/week");
  await expect(page.getByTestId("sales-line")).toContainText("On sale at QFC:");
  await expect(page.getByText("Fred Meyer")).toHaveCount(0);

  await page.getByTestId("plan-week").click();
  await expect(page).toHaveURL(/\/week\/plan$/);
  await expect(page.getByTestId("plan-total")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/QFC prices/).first()).toBeVisible();
  await expect(page.getByText("Fred Meyer")).toHaveCount(0);
});

test("QFC: a household with no prices yet hears so on the sales screen, in QFC words", async ({ page }) => {
  await createHousehold(page, "qfcnone");
  await chooseQfc(page);
  await page.goto("/week/sales");
  await expect(page.getByText("No prices for your store yet.")).toBeVisible();
});

test("Fred Meyer control: still sends, still reviews, still says Fred Meyer", async ({ page }) => {
  const email = await createHousehold(page, "fmcontrol");
  await chooseFredMeyer(page);
  await planTacos(page);
  await page.goto("/list");
  await expect(tabs(page).getByRole("tab").first()).toHaveText(/^Fred Meyer/);
  await expect(page.getByText("QFC")).toHaveCount(0);
  await expect(row(page, "Corn tortillas")).toContainText("No Fred Meyer match yet");
  await expect(page.getByText(/can’t send to a/)).toHaveCount(0);
  await openReview(page);
  await expect(page.getByRole("link", { name: "Connect Fred Meyer" })).toBeVisible();
  // A cart post from this household is not refused for its store: it gets as far as the missing connection.
  const res = await page.request.post("/api/kroger/cart", { data: { weekId: "00000000-0000-4000-8000-000000000000", lines: [] } });
  expect(await res.json()).not.toMatchObject({ reason: "store_cannot_send" });
  expect(await sendRows(email)).toHaveLength(0);
});

test("switching the store while the list is open: the list follows, with no stale Review button", async ({ page }) => {
  await createHousehold(page, "qfcswitch");
  await chooseFredMeyer(page);
  await planTacos(page);
  const main = page.getByRole("navigation", { name: "Main" });

  // The list is open on Fred Meyer, with its Review button.
  await main.getByRole("link", { name: "List" }).click();
  await expect(page).toHaveURL(/\/list$/);
  await expect(page.getByRole("link", { name: "Review and send to Fred Meyer" })).toBeVisible();
  await expect(tabs(page).getByRole("tab").first()).toHaveText(/^Fred Meyer/);

  // Switch to QFC inside the same session, then come back to the list through the tab bar (no reload).
  await main.getByRole("link", { name: "Household" }).click();
  await chooseQfc(page);
  await main.getByRole("link", { name: "List" }).click();
  await expect(page).toHaveURL(/\/list$/);
  await expect(tabs(page).getByRole("tab").first()).toHaveText(/^QFC/);
  await expect(page.getByRole("link", { name: /Review and send/ })).toHaveCount(0);
  await expect(page.getByText(CANT_SEND, { exact: true })).toBeVisible();
  await expect(page.getByText("Fred Meyer")).toHaveCount(0);

  // And back: Fred Meyer's button returns.
  await main.getByRole("link", { name: "Household" }).click();
  await chooseFred(page);
  await main.getByRole("link", { name: "List" }).click();
  await expect(page.getByRole("link", { name: "Review and send to Fred Meyer" })).toBeVisible();
  await expect(page.getByText(CANT_SEND)).toHaveCount(0);
});

test("switching the store from a second phone while the list is open: a reload shows QFC", async ({ page }) => {
  const email = await createHousehold(page, "qfctwo");
  await chooseFredMeyer(page);
  await planTacos(page);
  await page.goto("/list");
  await expect(page.getByRole("link", { name: "Review and send to Fred Meyer" })).toBeVisible();

  // The same household's store is changed under the open list.
  await useStore(email, { id: "01400376", name: "QFC - Tacoma Proctor" });
  await page.reload();
  await expect(tabs(page).getByRole("tab").first()).toHaveText(/^QFC/);
  await expect(page.getByRole("link", { name: /Review and send/ })).toHaveCount(0);
  await expect(page.getByText(CANT_SEND, { exact: true })).toBeVisible();
});
