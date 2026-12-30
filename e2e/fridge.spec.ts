import { expect, test, type Page, type Route } from "@playwright/test";
import { audit } from "./helpers/audit";
import { FOOD_JPG, routeFoodImages } from "./helpers/fixtures";
import { createHousehold } from "./helpers/household";
import { clientFor } from "./helpers/db";
import { setLook } from "./helpers/look";
import { pinToday } from "./helpers/clock";
import { nextButton, onQuestion } from "./helpers/plan";

// The photo-reading route is mocked in some of these, and WebKit lets requests from a worker-controlled page skip
// page.route, so they run without the worker.
test.use({ serviceWorkers: "block" });

test.beforeEach(async ({ page }) => {
  await routeFoodImages(page);
  await pinToday(page, "sun");
});

const take = (page: Page) => page.getByRole("button", { name: "Take a photo of your fridge" });
const checkScreen = (page: Page) => page.getByTestId("fridge-check");
const found = (page: Page) => page.getByRole("list", { name: "Foods in your photo" }).getByRole("listitem");
const chips = (page: Page) => page.getByRole("list", { name: "What you have" }).getByRole("listitem");
const heading = (page: Page, name: string) => page.getByRole("heading", { name, exact: true });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

async function choose(page: Page, name: string) {
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), button(page, name).click()]);
  await chooser.setFiles(FOOD_JPG);
}

async function openFoods(page: Page) {
  const email = await createHousehold(page);
  await page.goto("/week/plan?step=foods");
  await expect(onQuestion.foods(page)).toBeVisible();
  await expect(nextButton(page)).toBeEnabled({ timeout: 15_000 });
  return email;
}

const answerWith = (page: Page, reply: (route: Route) => Promise<void>) => page.route("**/api/plan/fridge", reply);

test("a fridge photo: check it, put it right, and its foods are the week's", async ({ page }) => {
  const email = await openFoods(page);
  await choose(page, "Take a photo of your fridge");
  await expect(heading(page, "We found 4 foods")).toBeVisible();
  await expect(page.getByAltText("Your photo")).toBeVisible();

  // Nothing counts yet: a wrong guess would take a food off the shopping list.
  const sb = await clientFor(email);
  const saved = async () => ((await sb.from("week_use_up").select("food")).data ?? []).map((r) => r.food).sort();
  expect(await saved()).toEqual([]);

  // One changed by hand, one by a tap on what else it could be, one off, one answered, one refused, one added.
  await button(page, "Change zucchini").click();
  await page.getByLabel("What is it?").fill("Leeks");
  await button(page, "Save").click();
  await button(page, "Change spinach").click();
  await page.getByRole("dialog").getByRole("button", { name: "kale" }).click();
  await button(page, "Take eggs off").click();
  await page.getByRole("group", { name: "Peppers or tomatoes?" }).getByRole("button", { name: "Tomatoes" }).click();
  await page.getByRole("group", { name: "Yogurt?" }).getByRole("button", { name: "No" }).click();
  await button(page, "Add a food").click();
  await page.getByLabel("What is it?").fill("feta, limes");
  await button(page, "Save").click();
  await expect(found(page)).toHaveText(["kale", "chickpeas", "leeks", "tomatoes", "feta", "limes"]);
  await expect(heading(page, "Not sure about these")).toHaveCount(0);

  await button(page, "Use these 6 foods").click();
  await expect(onQuestion.foods(page)).toBeVisible();
  await expect(chips(page)).toHaveCount(6);
  expect(await saved()).toEqual(["chickpeas", "feta", "kale", "leeks", "limes", "tomatoes"]);

  // Another photo leaves out what is there already.
  await choose(page, "Take another photo");
  await expect(found(page)).toHaveText(["spinach", "eggs", "zucchini"]);
  await nextFrame(page);
  await page.goBack();
  await expect(onQuestion.foods(page)).toBeVisible();
  await expect(chips(page)).toHaveCount(6);
  await nextButton(page).click();
  await expect(onQuestion.nights(page)).toBeVisible();
});

const nextFrame = (page: Page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))));

test("a photo left behind is gone: its foods never come back with the next one", async ({ page }) => {
  await openFoods(page);
  let release: () => void = () => undefined;
  const held = new Promise<void>((r) => (release = r));
  let calls = 0;
  await answerWith(page, async (route) => {
    calls++;
    if (calls === 1) await held;
    await route.fulfill({ json: { foods: [{ food: calls === 1 ? "beets" : "corn", couldBe: [] }], unsure: [] } }).catch(() => undefined);
  });
  await choose(page, "Take a photo of your fridge");
  await expect(heading(page, "Looking in your fridge…")).toBeVisible();
  await button(page, "Cancel").click();
  await expect(onQuestion.foods(page)).toBeVisible();
  await choose(page, "Take a photo of your fridge");
  await expect(heading(page, "We found 1 food")).toBeVisible();
  release();
  await page.waitForTimeout(300);
  await expect(found(page)).toHaveText(["corn"]);
});

test("no food, a limit reached and a failed save each say what to do", async ({ page }) => {
  await openFoods(page);
  await answerWith(page, (route) => route.fulfill({ json: { foods: [], unsure: [] } }));
  await choose(page, "Take a photo of your fridge");
  await expect(heading(page, "We couldn’t make out any food")).toBeVisible();

  await page.unroute("**/api/plan/fridge");
  await answerWith(page, (route) => route.fulfill({ status: 402, json: { error: "cap_reached" } }));
  await choose(page, "Try another photo");
  await expect(page.getByText("This month’s photo help is used up. You can still type your foods in.")).toBeVisible();
  await expect(button(page, "Try another photo")).toHaveCount(0);
  await button(page, "Type it in instead").click();
  await expect(onQuestion.foods(page)).toBeVisible();

  await page.unroute("**/api/plan/fridge");
  await choose(page, "Take a photo of your fridge");
  await expect(found(page)).toHaveCount(4);
  await page.route("**/rest/v1/week_use_up*", (route) =>
    route.request().method() === "POST" ? route.fulfill({ status: 500, json: { message: "boom" } }) : route.fallback(),
  );
  await button(page, "Use these 4 foods").click();
  await expect(page.getByText("That didn’t save. Try again.")).toBeVisible();
  await expect(found(page)).toHaveCount(4);
});

test("more foods than the week holds: it says how many to take off", async ({ page }) => {
  await openFoods(page);
  const names = ["milk", "feta", "limes", "kale", "carrots", "tofu", "chicken", "celery", "leeks", "pears", "plums"];
  await page.getByRole("textbox", { name: "Add foods" }).fill(names.join(", "));
  await button(page, "Add").click();
  await expect(chips(page)).toHaveCount(11, { timeout: 15_000 });
  await choose(page, "Take a photo of your fridge");
  await expect(page.getByText("There’s room for 1 food. Take 3 off to go on.")).toBeVisible();
  await expect(button(page, "Use these 4 foods")).toBeDisabled();
  for (const f of ["spinach", "chickpeas", "eggs"]) await button(page, `Take ${f} off`).click();
  await button(page, "Use this food").click();
  await expect(chips(page)).toHaveCount(12);
  await expect(take(page).or(button(page, "Take another photo"))).toBeDisabled();
});

for (const [device, width, height] of [["small phone", 360, 780], ["iPad", 820, 1180], ["laptop", 1280, 800]] as const) {
  for (const look of ["light", "dark"] as const) {
    test(`the photo screens on a ${device} (${look}): big enough controls, nothing sideways`, async ({ page }, testInfo) => {
      test.slow();
      await setLook(page, look);
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.setViewportSize({ width, height });
      await openFoods(page);
      const check = async (name: string) => {
        expect((await audit(page)).map((p) => `${name} ${p.what}: ${p.detail}`)).toEqual([]);
        await page.screenshot({ path: `e2e/screenshots/${testInfo.project.name}/fridge-${name}-${width}-${look}.png` });
      };
      await check("question");
      let release: () => void = () => undefined;
      const held = new Promise<void>((r) => (release = r));
      await answerWith(page, async (route) => {
        await held;
        await route.fallback();
      });
      await choose(page, "Take a photo of your fridge");
      await expect(heading(page, "Looking in your fridge…")).toBeVisible();
      await check("looking");
      release();
      await expect(found(page)).toHaveCount(4);
      await expect(checkScreen(page)).toBeVisible();
      await check("check");
      await button(page, "Change spinach").click();
      await expect(page.getByRole("dialog", { name: "Not spinach?" })).toBeVisible();
      await check("fix");
    });
  }
}
