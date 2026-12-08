import type { Page, TestInfo } from "@playwright/test";

/** Call before the first navigation: the page then records every message the worker sends it (see useOfflineShell). */
export async function installDiag(page: Page) {
  await page.addInitScript(() => {
    (window as unknown as { __basketDiag: unknown[] }).__basketDiag = [];
  });
}

/**
 * Call from afterEach. Only when the test did not end as expected, attaches what the worker and the page knew:
 * whether the page was controlled, the registration's states, the worker's own report (3 s limit) and the messages
 * the page received. Never throws.
 */
export async function attachDiagOnFailure(page: Page, testInfo: TestInfo) {
  if (testInfo.status === testInfo.expectedStatus) return;
  let body: string;
  try {
    const found = await page.evaluate(async () => {
      const sw = navigator.serviceWorker;
      const state = (w: ServiceWorker | null | undefined) => (w ? w.state : null);
      const reg = await sw.getRegistration("/");
      const out: Record<string, unknown> = {
        url: location.pathname,
        controller: !!sw.controller,
        registration: reg ? { active: state(reg.active), waiting: state(reg.waiting), installing: state(reg.installing) } : null,
        offlineReady: document.querySelector('[data-offline-ready="on"]') !== null,
      };
      const target = sw.controller ?? reg?.active;
      if (!target) out.diag = "no worker to ask";
      else {
        const id = Math.random().toString(36).slice(2);
        out.diag = await new Promise((resolve) => {
          const done = (v: unknown) => {
            sw.removeEventListener("message", on);
            clearTimeout(timer);
            resolve(v);
          };
          const on = (e: MessageEvent) => {
            if (e.data && e.data.type === "diag" && e.data.id === id) done(e.data);
          };
          const timer = setTimeout(() => done("no reply in 3 s"), 3000);
          sw.addEventListener("message", on);
          target.postMessage({ type: "diag", id });
        });
      }
      out.messagesReceived = (window as unknown as { __basketDiag?: unknown[] }).__basketDiag ?? "not installed";
      return out;
    });
    body = JSON.stringify(found, null, 2);
  } catch (err) {
    body = JSON.stringify({ unavailable: String(err) });
  }
  await testInfo.attach("worker-diag.json", { body, contentType: "application/json" });
}
