import type { Page } from "@playwright/test";

/**
 * Waits until the service worker is active and controls this origin (`navigator.serviceWorker.ready`). Call it right after
 * `createHousehold`, before the next `page.goto`: a hard navigation while the first install is still running can leave the
 * worker stuck in `installing`, and a page loaded before it is active gets none of its scripts saved.
 * If it does not become ready, this throws with the registration's installing / waiting / active states.
 */
export async function waitForWorkerReady(page: Page, timeoutMs = 15_000): Promise<void> {
  const state = await page.evaluate(async (ms) => {
    const read = async () => {
      const r = await navigator.serviceWorker.getRegistration();
      return r ? { installing: r.installing?.state ?? null, waiting: r.waiting?.state ?? null, active: r.active?.state ?? null } : "no registration";
    };
    const ready = await Promise.race([
      navigator.serviceWorker.ready.then(() => "ready" as const),
      new Promise<"timeout">((resolve) => setTimeout(() => resolve("timeout"), ms)),
    ]);
    return ready === "ready" ? ("ready" as const) : { timedOut: true as const, registration: await read() };
  }, timeoutMs);
  if (state !== "ready") {
    throw new Error(
      `The service worker was not ready after ${timeoutMs} ms (registration.installing/waiting/active: ${JSON.stringify(state.registration)}).`,
    );
  }
}
