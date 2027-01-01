import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { openHousehold } from "./helpers/open-household";
import { createHousehold } from "./helpers/household";
import { setLook } from "./helpers/look";
import { noonLosAngeles } from "./helpers/clock";
import { fakeEndpoint, householdToday, seedDinnerOn, stubPush } from "./helpers/reminders";
import { addDays } from "../lib/week/format";

// Release screenshots for Prep reminders (phase g). Test data only. They land in e2e/screenshots/<project>/ (git-ignored);
// the dark ones end in -castiron. Nothing here asserts more than "the thing to photograph is on screen".

const reminders = (page: Page): Locator => page.getByRole("region", { name: "Reminders" });
const dinnerTime = (page: Page): Locator => page.getByRole("region", { name: "Dinner time" });
const card = (page: Page): Locator => page.getByRole("region", { name: "To do ahead" });
const MARINATE = "Marinate the chicken";
const MOVE = "Move the salmon fillets from the freezer to the fridge";

/**
 * Playwright's WebKit has no service worker or PushManager, and Safari in a tab is not the Home Screen icon. For the
 * iPhone shots, pretend to be the Home Screen app with a push-capable worker; stubPush then fakes the subscription.
 */
async function fakeHomeScreenApp(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    if (typeof PushManager === "undefined") {
      class FakePushManager {}
      Object.defineProperty(window, "PushManager", { configurable: true, value: FakePushManager });
    }
    if (typeof Notification === "undefined") {
      class FakeNotification {
        static permission = "default";
        static requestPermission = async () => "granted";
      }
      Object.defineProperty(window, "Notification", { configurable: true, writable: true, value: FakeNotification });
    }
    Object.defineProperty(navigator, "standalone", { configurable: true, get: () => true });
    {
      const registration = { pushManager: Object.create(PushManager.prototype), scope: "/", active: {} };
      const worker = {
        ready: Promise.resolve(registration),
        controller: null,
        getRegistration: async () => registration,
        register: async () => registration,
        addEventListener: () => {},
        removeEventListener: () => {},
      };
      Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: worker });
    }
  });
}

/** Waits until no animation or view transition is running, so a shot never catches the card-to-sheet photo mid-flight. */
async function settled(page: Page): Promise<void> {
  await page.waitForFunction(
    () => {
      const doc = document as Document & { activeViewTransition?: unknown };
      return document.getAnimations().every((a) => a.playState !== "running") && !doc.activeViewTransition;
    },
    undefined,
    { timeout: 10_000 },
  );
  await page.waitForTimeout(300);
}

for (const [look, suffix] of [["light", ""], ["dark", "-castiron"]] as const) {
  test(`prep reminders screenshots, ${look}`, async ({ page, context, browserName }, info) => {
    test.slow();
    test.skip(info.project.name === "android-small", "phones only");
    const shots = `e2e/screenshots/${info.project.name}`;
    const shot = (name: string, fullPage = false) => page.screenshot({ path: `${shots}/${name}${suffix}.png`, fullPage });

    await context.grantPermissions(["notifications"]).catch(() => {});
    if (browserName !== "chromium") await fakeHomeScreenApp(context);
    await stubPush(context, fakeEndpoint());
    await setLook(page, look);
    const email = await createHousehold(page, `shots-${look}`);
    const { today } = await householdToday(email);

    // Reminders section, off then on (before any dinner exists, so the reminders job has nothing to send here).
    await openHousehold(page);
    const section = reminders(page);
    const turnOn = section.getByRole("button", { name: "Turn on reminders on this phone" });
    await expect(turnOn).toBeVisible();
    // Dinner time is its own row just above Reminders (it is set with reminders off too): start the shot there.
    const dinner = dinnerTime(page);
    await expect(dinner.getByLabel("Dinner is usually at")).toBeEnabled();
    await dinner.scrollIntoViewIfNeeded();
    await dinner.evaluate((el) => el.scrollIntoView({ block: "start" }));
    await shot("reminders-off");
    await turnOn.click();
    await expect(section.getByText("On for this phone")).toBeVisible();
    await expect(section.getByLabel("Quiet from")).toBeVisible();
    await dinner.evaluate((el) => el.scrollIntoView({ block: "start" }));
    await shot("reminders-on");
    await section.getByRole("button", { name: "Turn off on this phone" }).click();
    await expect(turnOn).toBeVisible();

    // Today's dinner is marinated for hours; tomorrow's needs a thaw tonight.
    await seedDinnerOn(email, today, {
      name: "Lemon herb chicken",
      steps: ["Marinate the chicken in lemon, garlic and herbs for 4 hours.", "Roast at 425 degrees until golden, about 35 minutes."],
    });
    await seedDinnerOn(email, addDays(today, 1), {
      name: "Baked salmon",
      steps: ["Thaw the salmon fillets in the fridge overnight.", "Bake at 400 degrees for 15 minutes."],
    });
    await page.clock.setFixedTime(noonLosAngeles(today));
    await page.goto("/week");
    await expect(card(page)).toBeVisible();
    await expect(card(page).getByRole("listitem")).toHaveCount(2);
    await expect(card(page)).toContainText(MARINATE);
    await expect(card(page)).toContainText(MOVE);
    await shot("prep-card");

    await page.getByRole("button", { name: `Done: ${MOVE}` }).click();
    await expect(card(page).getByRole("button", { name: `Undo: ${MOVE}` })).toBeVisible();
    await shot("prep-done");

    // Today's dinner sheet: its Ahead line, then the editor.
    await page.getByTestId("tonight").getByRole("button", { name: "Open the recipe" }).click();
    const sheet = page.getByRole("dialog", { name: "Lemon herb chicken" });
    await expect(sheet.getByTestId("meal-ahead")).toContainText("Ahead: marinate the chicken");
    await settled(page);
    await shot("ahead-line");
    await page.waitForTimeout(2000);
    await settled(page);
    await shot("ahead-line-later");

    await sheet.getByTestId("meal-ahead").getByRole("button", { name: "Edit" }).click();
    const ahead = page.getByRole("dialog", { name: "To do ahead" });
    await expect(ahead.getByTestId("ahead-item")).toHaveCount(1);
    await settled(page);
    await shot("ahead-edit");
  });
}
