import type { Page } from "@playwright/test";

/**
 * Keeps the page itself out of every view transition, so a morph only snapshots the photo that grows.
 *
 * Why: headless WebKit on Linux paints view-transition snapshots in software. At the iPhone project's 3x scale a
 * full-page (root) snapshot holds the main thread for 0.7 to 0.9 s per transition on a workstation and 3 to 5 s on
 * a CI runner, so a dinner's sheet shows seconds after the tap and every later step waits on it. Measured with the
 * root left in vs. kept out: 680 to 900 ms stalls vs. under 200 ms, and the sheet seen after about 950 ms vs. about
 * 200 ms (the C2 fix report has the numbers). A phone paints these snapshots on its GPU, so this is the test
 * machine's cost, not the app's. The morph still runs (the photo still grows and the update still comes from the
 * transition); only the full-page crossfade is left out. motion-week.spec.ts keeps the whole transition and checks it.
 */
export async function photoOnlyMorphs(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const add = () => {
      const style = document.createElement("style");
      style.dataset.e2e = "photo-only-morphs";
      style.textContent = ":root { view-transition-name: none; }";
      document.head.appendChild(style);
    };
    if (document.head) add();
    else document.addEventListener("DOMContentLoaded", add, { once: true });
  });
}
