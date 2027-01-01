import { expect, test, type Locator, type Page } from "@playwright/test";
import { answerPlan } from "./helpers/plan";
import { openHousehold, unfold } from "./helpers/open-household";
import { clientFor, planMeal, seedFavorites } from "./helpers/db";
import { routeFoodImages } from "./helpers/fixtures";
import { createHousehold } from "./helpers/household";
import { chooseStore as chooseFredMeyer, openReview, planTacos } from "./helpers/fred-meyer";
import { runBasketCheck, SALE_STORE, useStore } from "./helpers/sales";
import { setLook } from "./helpers/look";
import { jambalaya, pilaf } from "../lib/fixtures/plan";
import { pinToday } from "./helpers/clock";

// QFC and Safeway end to end. Runs on the fakes only (KROGER_FAKE=1, INSTACART_FAKE=1): nothing real is ever reached,
// no cart is ever sent. The server for the "no Instacart key" cases is a different one (e2e/nokey/).
test.use({ serviceWorkers: "block" });

const INSTACART_STAND_IN = "https://customers.dev.instacart.tools/**";
const FAKE_LINK = /^https:\/\/customers\.dev\.instacart\.tools\/store\/shopping_lists\/fake\?items=(\d+)$/;

test.beforeEach(async ({ page, context }) => {
  await routeFoodImages(page);
  await pinToday(page, "sun"); // every night is still ahead
  // The fake link opens a page that does not exist locally: a stand-in answers it. Anything else Instacart's is refused.
  await context.route(INSTACART_STAND_IN, (r) => r.fulfill({ status: 200, contentType: "text/html", body: "Instacart stand-in" }));
  await context.route(/instacart\.com/, (r) => r.abort());
});

const stores = (page: Page) => page.getByRole("region", { name: "Stores" });
const tabs = (page: Page) => page.getByRole("tablist", { name: "Stores" });
const tab = (page: Page, name: RegExp) => tabs(page).getByRole("tab", { name });
const row = (page: Page, name: string): Locator => page.getByTestId("list-row").filter({ hasText: name });
const bar = (page: Page) => page.getByTestId("list-bar");
const SAFEWAY_NOTE = /Includes \d+ Safeway items? at Basket’s estimate\. Instacart’s prices and fees are its own\./;
const CANT_SEND = "Basket can’t send to a QFC cart yet. Shop this list in the QFC app or at the store.";

/** Picks the Tacoma Proctor QFC (fixture store 01400376) by ZIP, in Household. Works from a fresh household or after another store. */
async function chooseQfc(page: Page): Promise<void> {
  await page.waitForURL(/\/(household|week|list)/);
  if (!/\/household$/.test(page.url())) await openHousehold(page);
  const s = stores(page);
  await s.getByRole("button", { name: /^(Choose store|Change)$/ }).click();
  await s.getByLabel("ZIP code").fill("98402");
  await s.getByRole("button", { name: "Search" }).click();
  await s.getByRole("button", { name: /QFC - Tacoma Proctor/ }).click();
  await expect(s.getByText("Your QFC", { exact: true }).last()).toBeVisible();
  await expect(s.getByText("Tacoma Proctor", { exact: true })).toBeVisible();
}

/** The list when one store has it all: no tabs, only the store's rows. */
const onlyStore = (page: Page, name: string) => page.locator("section, div").and(page.getByRole("region", { name, exact: true }));

/** Household → Stores → one kind of food → a store. */
async function moveKind(page: Page, kind: RegExp, dialog: string, store: string): Promise<void> {
  await openHousehold(page);
  const where = page.getByRole("region", { name: "Stores", exact: true });
  await where.getByRole("button", { name: kind }).click();
  await page.getByRole("dialog", { name: dialog }).getByRole("radio", { name: store }).click();
  await expect(page.getByRole("dialog", { name: dialog })).toBeHidden();
  await expect(where.getByRole("button", { name: kind })).toContainText(store);
}

/** Picks the Tacoma-Stevens Fred Meyer, from a fresh household or after another store. */
async function chooseFred(page: Page): Promise<void> {
  await page.waitForURL(/\/household$/);
  if (!/\/household$/.test(page.url())) await openHousehold(page);
  const s = stores(page);
  await s.getByRole("button", { name: /^(Choose store|Change)$/ }).click();
  await s.getByLabel("ZIP code").fill("98402");
  await s.getByRole("button", { name: "Search" }).click();
  await s.getByRole("button", { name: /Fred Meyer - Tacoma-Stevens/ }).click();
  await expect(s.getByText("Your Fred Meyer", { exact: true }).last()).toBeVisible();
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
  await openHousehold(page);
  await expect(stores(page).getByText("Fred Meyer or QFC")).toBeVisible();
  await chooseQfc(page);
  await expect(stores(page).getByText("QFC account")).toHaveCount(0);
  await expect(stores(page).getByText("Fred Meyer account")).toHaveCount(0);
  await expect(page.getByText("Fred Meyer", { exact: false })).toHaveCount(0);
  await page.reload();
  await unfold(page);
  await expect(stores(page).getByText("Your QFC", { exact: true }).last()).toBeVisible();

  // The list: the store, the row's price, the fixed line and no review.
  await planTacos(page);
  await page.goto("/list");
  await expect(onlyStore(page, "QFC")).toBeVisible();
  await expect(tabs(page)).toHaveCount(0);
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
  await expect(stores(page).getByText("Connected. Basket can’t send to a QFC cart yet.", { exact: true })).toBeVisible();
  await expect(stores(page).getByRole("link", { name: "Connect" })).toHaveCount(0);

  // The list still cannot send, and the review screen stays closed.
  await planTacos(page);
  await page.goto("/list");
  await expect(page.getByText(CANT_SEND, { exact: true })).toBeVisible();
  await page.goto("/list/review");
  await expect(page).toHaveURL(/\/list$/);
  expect(await sendRows(email)).toHaveLength(0);

  await openHousehold(page);
  await stores(page).getByRole("button", { name: "Disconnect" }).click();
  await expect(stores(page).getByText("QFC account")).toHaveCount(0);
  await expect(stores(page).getByRole("button", { name: "Disconnect" })).toHaveCount(0);
  await page.reload();
  await unfold(page);
  await expect(stores(page).getByText("QFC account")).toHaveCount(0);
  await expect(stores(page).getByText("Your QFC", { exact: true }).last()).toBeVisible();
});

test("QFC: sales and Plan my week say QFC", async ({ page, request }) => {
  const email = await createHousehold(page, "qfcsales");
  await seedFavorites(email, [jambalaya, pilaf].map((meal) => ({ meal })));
  // The fake's one sale store, under a QFC name: only the chain word differs from the Fred Meyer sales tests.
  await useStore(email, { id: SALE_STORE.id, name: "QFC - Tacoma-Sprague" });
  expect(await runBasketCheck(request)).toEqual({ stopped: "none_due" });

  await page.goto("/week/add?day=sat&slot=dinner");
  await expect(page.getByRole("region", { name: "On sale at QFC" })).toBeVisible();
  await expect(page.getByText("Fred Meyer")).toHaveCount(0);

  await page.goto("/week");
  await page.getByTestId("plan-week").click();
  await answerPlan(page);
  await expect(page.getByTestId("plan-total")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/QFC prices/).first()).toBeVisible();
  await expect(page.getByText("Fred Meyer")).toHaveCount(0);
});

test("QFC: a household with no prices yet sees no sale, and nothing about it", async ({ page }) => {
  const email = await createHousehold(page, "qfcnone");
  await seedFavorites(email, [{ meal: jambalaya }]);
  await chooseQfc(page);
  await page.goto("/week/add?day=sat&slot=dinner");
  await expect(page.getByTestId("liked-dinner")).toHaveCount(1);
  await expect(page.getByText(/On sale at/)).toHaveCount(0);
});

test("Fred Meyer control: still sends, still reviews, still says Fred Meyer", async ({ page }) => {
  const email = await createHousehold(page, "fmcontrol");
  await chooseFredMeyer(page);
  await planTacos(page);
  await page.goto("/list");
  await expect(onlyStore(page, "Fred Meyer")).toBeVisible();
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
  await expect(onlyStore(page, "Fred Meyer")).toBeVisible();

  // Switch to QFC inside the same session, then come back to the list through the tab bar (no reload).
  await main.getByRole("link", { name: "Household" }).click();
  await unfold(page);
  await chooseQfc(page);
  await main.getByRole("link", { name: "List" }).click();
  await expect(page).toHaveURL(/\/list$/);
  await expect(onlyStore(page, "QFC")).toBeVisible();
  await expect(page.getByRole("link", { name: /Review and send/ })).toHaveCount(0);
  await expect(page.getByText(CANT_SEND, { exact: true })).toBeVisible();
  await expect(page.getByText("Fred Meyer")).toHaveCount(0);

  // And back: Fred Meyer's button returns.
  await main.getByRole("link", { name: "Household" }).click();
  await unfold(page);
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
  await expect(onlyStore(page, "QFC")).toBeVisible();
  await expect(page.getByRole("link", { name: /Review and send/ })).toHaveCount(0);
  await expect(page.getByText(CANT_SEND, { exact: true })).toBeVisible();
});

// ---------------------------------------------------------------------------------------------------------------
// Safeway (INSTACART_FAKE=1)

test("Safeway: a food moved there is estimated, marked as a guess, and one tap opens Instacart", async ({ page, context }, testInfo) => {
  // A household, a plan, a move, the list, a tap and the new tab, with screenshots: about 30 s on both phones.
  test.slow();
  const shots = `e2e/screenshots/${testInfo.project.name}`;
  await createHousehold(page, "safeway");
  await planTacos(page);

  // Household: the Safeway row, and the choice of Safeway for a kind of food.
  await openHousehold(page);
  await expect(stores(page).getByText("Safeway", { exact: true })).toBeVisible();
  await expect(stores(page).getByText("Through Instacart. Prices and checkout are in Instacart.")).toBeVisible();
  await moveKind(page, /^Produce/, "Produce", "Safeway");

  // The list: a second tab holding the onion, estimated and marked as a guess.
  await page.goto("/list");
  await expect(tabs(page).getByRole("tab")).toHaveCount(2);
  await expect(tab(page, /^Safeway.*, 1$/)).toBeVisible();
  await expect(tab(page, /^Fred Meyer.*, 3$/)).toBeVisible();
  await expect(bar(page).getByText(/so far/)).toBeVisible();
  await expect(bar(page).getByText("Includes 0 Safeway")).toHaveCount(0);
  await tab(page, /^Safeway/).click();
  await expect(row(page, "Yellow onion").getByText("estimate", { exact: true })).toBeVisible();
  await expect(row(page, "Yellow onion").getByRole("link", { name: /Search/ })).toHaveCount(0);
  await expect(bar(page).getByText("Includes 1 Safeway item at Basket’s estimate. Instacart’s prices and fees are its own.")).toBeVisible();
  await expect(page.getByText("Estimated total, for the amounts you’ll use")).toBeVisible();

  // The line above the button, then one tap: a new tab at the Instacart link.
  const above = "You’ll pick Safeway and pay in Instacart. Basket doesn’t see your order. Instacart’s prices and fees are its own. Instacart prices often run higher than in the store.";
  await expect(page.getByText(above, { exact: true })).toBeVisible();
  const shop = page.getByRole("button", { name: "Shop on Instacart" });
  await expect(shop).toBeEnabled();
  expect(Math.round((await shop.boundingBox())?.height ?? 0)).toBe(46);
  await page.screenshot({ path: `${shots}/more-stores-safeway-list.png` });
  // The REAL button: no stubbed request, no hand-set Origin. The browser's own POST must reach the route.
  const posts: { status: number; origin: string | undefined; location: string | undefined }[] = [];
  context.on("response", (r) => {
    if (r.url().endsWith("/api/instacart/list") && r.request().method() === "POST")
      posts.push({ status: r.status(), origin: r.request().headers()["origin"], location: r.headers()["location"] });
  });
  const [popup] = await Promise.all([context.waitForEvent("page"), shop.click()]);
  await popup.waitForURL(FAKE_LINK);
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0].origin).toBe(new URL(page.url()).origin);
  expect(posts[0].status).toBe(303);
  expect(posts[0].location).toMatch(FAKE_LINK);
  expect(FAKE_LINK.exec(popup.url())?.[1]).toBe("1");
  await expect(page.getByText("Opened Instacart. Pick Safeway there, then check your cart before you pay.", { exact: true })).toBeVisible();
  await expect(page.getByText(above, { exact: true })).toHaveCount(0);
  await popup.close();

  // This week and Plan my week carry the same note.
  await page.goto("/week");
  await expect(page.getByText(SAFEWAY_NOTE)).toBeVisible();
});

test("Safeway: the note and the guess show on Plan my week", async ({ page }) => {
  test.slow(test.info().project.name === "iphone-17");
  const email = await createHousehold(page, "safewayplan");
  const ids = await seedFavorites(email, [jambalaya, pilaf].map((meal) => ({ meal })));
  await planMeal(email, ids[jambalaya.name], "thu");
  await moveKind(page, /^Produce/, "Produce", "Safeway");
  // The list saves Basket's estimates; Plan my week then counts the Safeway foods at them.
  await page.goto("/list");
  await tab(page, /^Safeway/).click();
  await expect(page.getByTestId("list-row").getByText("estimate", { exact: true }).first()).toBeVisible();
  await page.goto("/week");
  await page.getByTestId("plan-week").click();
  await answerPlan(page);
  await expect(page.getByTestId("plan-total")).toBeVisible({ timeout: 15_000 });
  // In the page itself: the week turning away is still drawn for a moment, with its own note.
  await expect(page.getByRole("main").getByText(SAFEWAY_NOTE)).toBeVisible({ timeout: 15_000 });
});

test("Safeway: Review counts it, and the over-budget question says about", async ({ page }) => {
  const email = await createHousehold(page, "safewayrev");
  await chooseFredMeyer(page);
  await planTacos(page);
  await moveKind(page, /^Produce/, "Produce", "Safeway");
  await openReview(page);
  await page.getByRole("link", { name: "Connect Fred Meyer" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Fred Meyer is connected." })).toBeVisible();
  await expect(page.getByTestId("review-line").first()).toBeVisible();
  await expect(page.getByText(SAFEWAY_NOTE).first()).toBeVisible();

  await openHousehold(page);
  const budget = page.getByRole("region", { name: "Budget" });
  await budget.getByLabel("Weekly budget target").fill("1");
  await budget.getByLabel("Wiggle room").fill("0");
  await budget.getByLabel("Wiggle room").press("Tab");
  const sb = await clientFor(email);
  await expect
    .poll(async () => {
      const { data } = await sb.from("households").select("budget_cents, cushion_cents");
      return `${data?.[0]?.budget_cents}/${data?.[0]?.cushion_cents}`;
    })
    .toBe("100/0");
  await page.goto("/list/review");
  await expect(page.getByTestId("review-line").first()).toBeVisible();
  await page.getByTestId("send-cart").click();
  const ask = page.getByRole("dialog", { name: "Over budget" });
  await expect(ask.getByText(/^You’re about \$[\d,.]+ over your budget\. Add to cart anyway\?$/)).toBeVisible();
  await expect(ask.getByText(SAFEWAY_NOTE)).toBeVisible();
  await ask.getByRole("button", { name: "Go back" }).click();
  expect(await sendRows(email)).toHaveLength(0);
});

test("link-back and errors", async ({ page }) => {
  await createHousehold(page, "safewayic");
  await page.goto("/list?store=safeway");
  await expect(onlyStore(page, "Safeway")).toBeVisible();

  await page.goto("/list?store=safeway&ic=busy");
  await expect(page.getByTestId("instacart-answer")).toHaveText("Instacart is busy. Try again in a minute.");
  await expect(page).toHaveURL(/\/list\?store=safeway$/);
  await page.reload();
  await expect(onlyStore(page, "Safeway")).toBeVisible();
  await expect(page.getByTestId("instacart-answer")).toHaveCount(0);
});

test("the route: signed out goes to sign-in, a post from another site is refused, and an empty list says so", async ({ page, request }) => {
  // Signed out (the bare request has no session).
  const out = await request.post("/api/instacart/list", { headers: { origin: "http://localhost:3000" }, form: { items: "[]" }, maxRedirects: 0 });
  expect(out.status()).toBe(303);
  expect(new URL(out.headers()["location"]).pathname).toBe("/login");

  await createHousehold(page, "safewayroute");
  const foreign = await page.request.post("/api/instacart/list", { headers: { origin: "https://example.com" }, form: { items: "[]" }, maxRedirects: 0 });
  expect(foreign.status()).toBe(403);
  const empty = await page.request.post("/api/instacart/list", { headers: { origin: "http://localhost:3000" }, form: { items: "[]" }, maxRedirects: 0 });
  expect(empty.status()).toBe(303);
  expect(empty.headers()["location"]).toMatch(/\/list\?store=safeway&ic=empty$/);
});

// ---------------------------------------------------------------------------------------------------------------
// Four tabs at 360 px

for (const look of ["light", "dark"] as const) {
  test(`four tabs can each be reached at 360 px in ${look === "light" ? "Butter" : "Cast Iron"}`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === "iphone-17", "the 360 px check runs on one engine");
    await page.setViewportSize({ width: 360, height: 800 });
    await setLook(page, look);
    const email = await createHousehold(page, `fourtabs${look}`);
    await planTacos(page);
    await chooseFredMeyer(page);
    // One food from each of the other stores, so all four have something to buy.
    const db = await clientFor(email);
    const { data: home } = await db.from("households").select("id").single();
    const { error } = await db.from("item_store").insert([["corn tortillas", "amazon"], ["black beans", "costco"], ["yellow onion", "safeway"]].map(([canonical, store]) => ({ household_id: home!.id, canonical, store })));
    expect(error).toBeNull();
    await page.goto("/list");
    const list = tabs(page);
    await expect(list.getByRole("tab")).toHaveCount(4);
    await expect(tab(page, /^Fred Meyer, \d+$/)).toBeVisible();

    // The tabs keep their size and scroll sideways inside their own row; the page itself never does.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    for (const t of await list.getByRole("tab").all()) {
      const name = await t.innerText();
      await t.scrollIntoViewIfNeeded();
      const b = (await t.boundingBox())!;
      expect(b.width, name).toBeGreaterThanOrEqual(44);
      expect(b.height, name).toBeGreaterThanOrEqual(44);
      expect(b.x, name).toBeGreaterThanOrEqual(-0.5);
      expect(b.x + b.width, name).toBeLessThanOrEqual(360.5);
      expect(await t.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), `"${name}" is clipped`).toBe(true);
    }
    await tab(page, /^Safeway/).click();
    const shop = page.getByRole("button", { name: "Shop on Instacart" });
    await expect(shop).toBeVisible();
    const sb = (await shop.boundingBox())!;
    expect(sb.x).toBeGreaterThanOrEqual(0);
    expect(sb.x + sb.width).toBeLessThanOrEqual(360);
    await page.screenshot({ path: `e2e/screenshots/${testInfo.project.name}/more-stores-four-tabs-${look}.png` });
  });
}
